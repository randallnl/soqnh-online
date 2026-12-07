import type { ContentImageAttachment } from "./media";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const extensions = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/webp": "webp",
	"image/gif": "gif",
} as const;

export class ImageUploadError extends Error {
	constructor(public readonly reason: "too-large" | "unsupported" | "invalid") {
		super(reason);
		this.name = "ImageUploadError";
	}
}

export function requireUploadRequestSize(request: Request, maximumImages = 1) {
	const contentLength = Number(request.headers.get("Content-Length") ?? "0");
	if (contentLength > MAX_IMAGE_BYTES * maximumImages + 256 * 1024) {
		throw new ImageUploadError("too-large");
	}
}

function matchesSignature(bytes: Uint8Array, type: keyof typeof extensions) {
	if (type === "image/png") return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
	if (type === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
	if (type === "image/gif") return bytes.length >= 6 && new TextDecoder().decode(bytes.slice(0, 6)).match(/^GIF8[79]a$/) !== null;
	return bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF" && new TextDecoder().decode(bytes.slice(8, 12)) === "WEBP";
}

export async function uploadIdentityImage(
	env: Env,
	file: FormDataEntryValue | null,
	kind: "profile-photos" | "org-logos" | "org-photos" | "spotlight-images" | "event-covers" | "affiliation-logos",
	ownerId: string,
) {
	if (!(file instanceof File) || file.size === 0) return null;
	if (file.size > MAX_IMAGE_BYTES) throw new ImageUploadError("too-large");
	if (!(file.type in extensions)) throw new ImageUploadError("unsupported");
	const type = file.type as keyof typeof extensions;
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!matchesSignature(bytes, type)) throw new ImageUploadError("invalid");
	const key = `${kind}/${ownerId}-${crypto.randomUUID()}.${extensions[type]}`;
	await env.ASSETS.put(key, bytes, {
		httpMetadata: { contentType: type, cacheControl: "private, max-age=3600" },
		customMetadata: { ownerId, kind },
	});
	return key;
}

export async function uploadContentImage(
	env: Env,
	file: FormDataEntryValue | null,
	uploaderId: string,
): Promise<ContentImageAttachment | null> {
	if (!(file instanceof File) || file.size === 0) return null;
	if (file.size > MAX_IMAGE_BYTES) throw new ImageUploadError("too-large");
	if (!(file.type in extensions)) throw new ImageUploadError("unsupported");
	const type = file.type as keyof typeof extensions;
	const bytes = new Uint8Array(await file.arrayBuffer());
	if (!matchesSignature(bytes, type)) throw new ImageUploadError("invalid");
	const id = crypto.randomUUID();
	const objectKey = `content-images/${uploaderId}-${id}.${extensions[type]}`;
	await env.ASSETS.put(objectKey, bytes, {
		httpMetadata: { contentType: type, cacheControl: "private, max-age=3600" },
		customMetadata: { uploaderId, kind: "content-image" },
	});
	return {
		id,
		objectKey,
		filename: file.name.replace(/^.*[\\/]/, "").slice(0, 240) || `image.${extensions[type]}`,
		contentType: type,
		byteSize: file.size,
	};
}

export async function deleteIdentityImage(env: Env, objectKey: string | null) {
	if (!objectKey || (!objectKey.startsWith("profile-photos/") && !objectKey.startsWith("org-logos/") && !objectKey.startsWith("org-photos/") && !objectKey.startsWith("spotlight-images/"))) return;
	await env.ASSETS.delete(objectKey);
}

export async function deleteContentImage(env: Env, objectKey: string | null) {
	if (!objectKey?.startsWith("content-images/")) return;
	await env.ASSETS.delete(objectKey);
}
