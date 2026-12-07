/** For APIs such as requestUrl that cannot be aborted: stop waiting after `ms`. */
export async function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
	const signal = AbortSignal.timeout(ms);
	return Promise.race([
		work,
		new Promise<never>((_resolve, reject) => {
			signal.addEventListener('abort', () => reject(new Error(message)));
		}),
	]);
}
