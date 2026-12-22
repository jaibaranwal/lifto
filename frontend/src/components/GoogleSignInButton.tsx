import { useEffect, useRef, useState } from 'react';

interface GoogleCredentialResponse {
  credential?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: GoogleCredentialResponse) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              width?: number;
            }
          ) => void;
        };
      };
    };
  }
}

interface GoogleSignInButtonProps {
  clientId?: string | null;
  enabled?: boolean;
  onCredential: (credential: string) => Promise<void> | void;
  labelText?: 'signin_with' | 'signup_with' | 'continue_with';
}

export function GoogleSignInButton({
  clientId,
  enabled,
  onCredential,
  labelText = 'continue_with',
}: GoogleSignInButtonProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [sdkReady, setSdkReady] = useState(
    typeof window !== 'undefined' && Boolean(window.google?.accounts?.id)
  );

  useEffect(() => {
    if (!enabled || !clientId) return;
    if (window.google?.accounts?.id) {
      setSdkReady(true);
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    const onLoad = () => setSdkReady(true);
    if (existing) {
      existing.addEventListener('load', onLoad);
      return () => existing.removeEventListener('load', onLoad);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.addEventListener('load', onLoad);
    document.head.appendChild(script);
    return () => script.removeEventListener('load', onLoad);
  }, [enabled, clientId]);

  useEffect(() => {
    if (!enabled || !clientId || !sdkReady || !containerRef.current || !window.google?.accounts?.id) {
      return;
    }
    containerRef.current.innerHTML = '';
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: (res) => {
        if (res.credential) {
          void onCredential(res.credential);
        }
      },
    });
    window.google.accounts.id.renderButton(containerRef.current, {
      theme: 'outline',
      size: 'large',
      text: labelText,
      width: 340,
    });
  }, [enabled, clientId, sdkReady, labelText, onCredential]);

  if (!enabled || !clientId) {
    return (
      <div className="rounded-control border border-slate-200 bg-slate-50 px-3 py-2 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-400">
        Sign in with Google is unavailable until Google OAuth Client ID is configured on the server.
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      <div ref={containerRef} className="min-h-[42px]" />
    </div>
  );
}
