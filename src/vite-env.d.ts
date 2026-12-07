/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_PLATFORM?: 'yandex' | 'vk' | 'auto';
  readonly VITE_VK_APP_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
