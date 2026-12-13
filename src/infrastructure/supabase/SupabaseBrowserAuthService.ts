import type { SupabaseClient } from '@supabase/supabase-js';
import type { IBrowserAuthService } from '@/domain/repositories/IAuthRepository';

export class SupabaseBrowserAuthService implements IBrowserAuthService {
  constructor(private readonly client: SupabaseClient) {}

  async getGoogleOAuthUrl(redirectTo: string): Promise<string> {
    const { data, error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data.url) throw new Error('No se pudo iniciar el login con Google.');
    return data.url;
  }

  async exchangeCodeForSession(code: string): Promise<void> {
    const { error } = await this.client.auth.exchangeCodeForSession(code);
    if (error) throw new Error('No se pudo completar el inicio de sesión.');
  }
}
