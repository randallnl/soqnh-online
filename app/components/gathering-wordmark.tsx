import { gatheringTagline } from "~/lib/queer-connection";

export function GatheringWordmark({ name }: { name: string }) {
	return <h1 className="gathering-wordmark">
		<img src="/brand/nh-queer-connection.png" width="800" height="800" alt={`${name}. ${gatheringTagline}`} />
	</h1>;
}
