import { useEffect, useState } from "react";
import { Link } from "react-router";
import { GatheringWordmark, gatheringFonts } from "./gathering-wordmark";

export type PublicHeroSlide = {
	theme?: "queer-connection";
	id: string;
	isSpotlight: boolean;
	eyebrow: string | null;
	headline: string;
	message: string;
	imageAlt: string;
	imageUrl: string;
	photoCredit: string | null;
	primaryButtonLabel: string | null;
	primaryButtonUrl: string | null;
	secondaryButtonLabel: string | null;
	secondaryButtonUrl: string | null;
};

function SlideLink({ label, url, secondary = false }: { label: string | null; url: string | null; secondary?: boolean }) {
	if (!label || !url) return null;
	const className = secondary ? "button public-home-hero-secondary" : "button button--primary";
	if (url.startsWith("/")) return <Link className={className} to={url}>{label}</Link>;
	return <a className={className} href={url} rel="noopener noreferrer" target="_blank">{label}</a>;
}

export function PublicHeroCarousel({ slides }: { slides: PublicHeroSlide[] }) {
	const [activeIndex, setActiveIndex] = useState(0);
	const [manualPaused, setManualPaused] = useState(false);
	const [interactionPaused, setInteractionPaused] = useState(false);
	const [reduceMotion, setReduceMotion] = useState(false);
	const paused = manualPaused || interactionPaused;

	useEffect(() => {
		const query = window.matchMedia("(prefers-reduced-motion: reduce)");
		const update = () => setReduceMotion(query.matches);
		update();
		query.addEventListener("change", update);
		return () => query.removeEventListener("change", update);
	}, []);

	useEffect(() => {
		if (slides.length < 2 || paused || reduceMotion) return;
		const timer = window.setInterval(() => setActiveIndex((index) => (index + 1) % slides.length), 7000);
		return () => window.clearInterval(timer);
	}, [paused, reduceMotion, slides.length]);

	useEffect(() => {
		if (activeIndex >= slides.length) setActiveIndex(0);
	}, [activeIndex, slides.length]);

	const move = (amount: number) => setActiveIndex((index) => (index + amount + slides.length) % slides.length);

	return <section
		aria-label={slides[0]?.isSpotlight ? "Featured community spotlights" : "Welcome to NH Connect"}
		aria-roledescription="carousel"
		className="public-home-carousel"
		onBlurCapture={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setInteractionPaused(false); }}
		onFocusCapture={() => setInteractionPaused(true)}
		onMouseEnter={() => setInteractionPaused(true)}
		onMouseLeave={() => setInteractionPaused(false)}
	>
		{slides.some(slide => slide.theme === "queer-connection") && <link rel="stylesheet" href={gatheringFonts} />}
		<div aria-live="off" className="public-home-carousel-slides">
			{slides.map((slide, index) => <article
				aria-hidden={index !== activeIndex}
				data-theme={slide.theme}
				aria-label={`${index + 1} of ${slides.length}: ${slide.headline}`}
				className={`public-home-carousel-slide${index === activeIndex ? " public-home-carousel-slide--active" : ""}`}
				inert={index !== activeIndex}
				key={slide.id}
			>
				<div className="spotlight-poster-copy">
					{slide.isSpotlight && <span className="community-spotlight-label">Community Spotlight</span>}
					{slide.eyebrow && !(slide.isSpotlight && /^community\s+spotlights?:?$/i.test(slide.eyebrow.trim())) && (
						<p className="eyebrow">{slide.eyebrow}</p>
					)}
					{slide.theme === "queer-connection" ? <GatheringWordmark name={slide.headline} /> : <h1>{slide.headline}</h1>}
					<p>{slide.message}</p>
					{slide.theme === "queer-connection" && <div className="gathering-details">Free on Zoom · Hosted by Randall of Queerlective</div>}
					{(slide.primaryButtonLabel || slide.secondaryButtonLabel) && <div className="public-home-hero-actions">
						<SlideLink label={slide.primaryButtonLabel} url={slide.primaryButtonUrl} />
						<SlideLink label={slide.secondaryButtonLabel} secondary url={slide.secondaryButtonUrl} />
					</div>}
				</div>
				<figure className="spotlight-poster-photo">
					<div><img src={slide.imageUrl} alt={slide.imageAlt} fetchPriority={index === 0 ? "high" : "auto"} /></div>
					{slide.photoCredit && <figcaption>{slide.photoCredit}</figcaption>}
				</figure>
			</article>)}
		</div>
		{slides.length > 1 && <div className="public-home-carousel-controls">
			<button aria-label="Previous spotlight" onClick={() => move(-1)} type="button">←</button>
			<div aria-label="Choose a spotlight" className="public-home-carousel-dots" role="group">
				{slides.map((slide, index) => <button aria-label={`Show ${slide.headline}`} aria-pressed={index === activeIndex} key={slide.id} onClick={() => setActiveIndex(index)} type="button" />)}
			</div>
			<button aria-label="Next spotlight" onClick={() => move(1)} type="button">→</button>
			{!reduceMotion && <button aria-label={manualPaused ? "Resume automatic rotation" : "Pause automatic rotation"} className="public-home-carousel-pause" onClick={() => setManualPaused((value) => !value)} type="button">{manualPaused ? "Play" : "Pause"}</button>}
		</div>}
	</section>;
}
