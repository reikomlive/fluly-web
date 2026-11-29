declare global {
	namespace App {
		interface Error {
			message: string;
		}
		// No locals, no PageData: the server holds no per-request state.
	}
}
export {};
