export interface AuthUser {
  id: string;
  email: string | null;
}

/**
 * Contrato de autenticación. `application` y `presentation` solo conocen
 * esta interfaz — `infrastructure/supabase/repositories/SupabaseAuthRepository`
 * es la única implementación hoy, pero podría cambiarse sin tocar casos de uso.
 */
export interface IAuthRepository {
  signIn(email: string, password: string): Promise<AuthUser>;
  signUp(email: string, password: string, fullName?: string): Promise<AuthUser>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string, redirectTo: string): Promise<void>;
  updatePassword(newPassword: string): Promise<void>;
  signInWithGoogle(redirectTo: string): Promise<{ url: string }>;
  getCurrentUser(): Promise<AuthUser | null>;
}

/**
 * Autenticación que corre en el navegador (app nativa con Capacitor): pedir
 * la URL de OAuth sin redirigir y canjear el `code` del deep link por sesión.
 */
export interface IBrowserAuthService {
  /** URL del proveedor de Google para abrir en el navegador del sistema. Lanza si falla. */
  getGoogleOAuthUrl(redirectTo: string): Promise<string>;
  /** Canjea el código de retorno por una sesión. Lanza si falla. */
  exchangeCodeForSession(code: string): Promise<void>;
}
