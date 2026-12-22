export const gatheringFonts = "https://fonts.googleapis.com/css2?family=Anton&family=Patrick+Hand&display=swap";

export function GatheringWordmark({ name }: { name: string }) {
	return <h1 className="gathering-wordmark" aria-label={name}>
		<svg viewBox="0 0 540 450" aria-hidden="true">
			{["NH", "QUEER", "CONNECTION"].map((word, i) => (
				<g key={word} transform={`translate(270 ${87 + i * 136}) rotate(${[-1, 1, -3][i]})`}>
					<rect x="-242" y="-73" width="484" height="146" fill={["#ff791f", "#00516e", "#e565e7"][i]} />
					<text y="49" textAnchor="middle" textLength={[110, 265, 452][i]} lengthAdjust="spacingAndGlyphs" fill={["#ffe256", "#99f06b", "#e6ffdc"][i]}>{word}</text>
				</g>
			))}
			<path fill="#ffe256" d="M26 115q0 32 26 32-26 0-26 32 0-32-26-32 26 0 26-32M510 231q0 32 26 32-26 0-26 32 0-32-26-32 26 0 26-32"/>
		</svg>
	</h1>;
}
