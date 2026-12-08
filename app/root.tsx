import {
	isRouteErrorResponse,
	Links,
	Meta,
	Outlet,
	Scripts,
	ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import "./app.css";

export const meta: Route.MetaFunction = () => [
	{ title: "NH Connect" },
	{
		name: "description",
		content:
			"A public directory and private collaboration hub for New Hampshire's queer community ecosystem.",
	},
];

export function Layout({ children }: { children: React.ReactNode }) {
	return (
		<html lang="en" data-theme="light">
			<head>
				<meta charSet="utf-8" />
				<meta name="viewport" content="width=device-width, initial-scale=1" />
				<meta name="theme-color" content="#f7b7cd" />
				<link rel="icon" href="/favicon.ico" sizes="any" />
				<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png" />
				<link rel="icon" href="/icon-192.png" sizes="192x192" type="image/png" />
				<link rel="icon" href="/brand/nh-connect.svg" sizes="any" type="image/svg+xml" />
				<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180" />
				<link rel="preconnect" href="https://fonts.googleapis.com" />
				<link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
				<link
					href="https://fonts.googleapis.com/css2?family=Fira+Sans:wght@400;500;600;700;800&family=Nunito:wght@700;800;900&display=swap"
					rel="stylesheet"
				/>
				<Meta />
				<Links />
			</head>
			<body>
				{children}
				<ScrollRestoration />
				<Scripts />
			</body>
		</html>
	);
}

export default function App() {
	return <Outlet />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
	let message = "Something went sideways";
	let details = "An unexpected error occurred.";
	let stack: string | undefined;

	if (isRouteErrorResponse(error)) {
		message = error.status === 404 ? "Page not found" : "Request error";
		details =
			error.status === 404
				? "That page is not part of the ecosystem yet."
				: error.statusText || details;
	} else if (import.meta.env.DEV && error && error instanceof Error) {
		details = error.message;
		stack = error.stack;
	}

	return (
		<main className="error-page">
			<div className="error-card">
				<a className="brand-lockup brand-lockup--dark" href="/">
					<img alt="" className="brand-logo" src="/brand/nh-connect.svg" />
					<span>NH Connect</span>
				</a>
				<p className="eyebrow">{isRouteErrorResponse(error) ? error.status : "Error"}</p>
				<h1>{message}</h1>
				<p>{details}</p>
				<a className="button button--primary" href="/">
					Return to the directory
				</a>
			</div>
			{stack && (
				<pre className="error-stack">
					<code>{stack}</code>
				</pre>
			)}
		</main>
	);
}
