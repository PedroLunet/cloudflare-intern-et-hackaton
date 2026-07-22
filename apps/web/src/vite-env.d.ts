/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MOCK?: string;
  readonly VITE_API_BASE?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  turnstile?: {
    render: (
      container: HTMLElement,
      options: {
        sitekey: string;
        theme: "light" | "dark" | "auto";
        callback: (token: string) => void;
        "expired-callback": () => void;
      },
    ) => string;
    remove: (widgetId: string) => void;
  };
}
