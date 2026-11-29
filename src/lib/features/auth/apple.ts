// The Apple sign-in switch. Off unless the server is started with PUBLIC_APPLE_SIGN_IN=true (see ARCHITECTURE.md, "Apple sign-in setup").
import { env } from '$env/dynamic/public';
import { isAppleSignInEnabled } from '../../domain/apple-sign-in';

export const appleSignInEnabled = (): boolean => isAppleSignInEnabled(env.PUBLIC_APPLE_SIGN_IN);
