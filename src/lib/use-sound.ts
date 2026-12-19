import type { Attachment } from "svelte/attachments";

export type UseSoundOptions = {
	volume?: number;
};

export function useSound(
	src: string,
	events: (keyof HTMLElementEventMap)[] = ["click"],
	options: UseSoundOptions = {}
): () => Attachment<HTMLElement> {
	const volume = options.volume ?? 1;

	return () => (node) => {
		const play = () => {
			try {
				const audio = new Audio(src);
				audio.volume = volume;
				void audio.play().catch(() => {
					// ignore autoplay/playback errors
				});
			} catch {
				// ignore unsupported audio environments
			}
		};

		for (const eventName of events) {
			node.addEventListener(eventName, play);
		}

		return () => {
			for (const eventName of events) {
				node.removeEventListener(eventName, play);
			}
		};
	};
}
