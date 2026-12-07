import React, { useEffect, useState } from 'react';
import type { SupportedLang } from '@yandex-sdk';
import {
  detectBrowserLang,
  fetchVkRuntimeConfig,
  getCachedVkRuntimeConfig,
} from '../../sdk/vkGate';
import './VkOnlyGate.css';

interface VkGateCopy {
  pageTitle: string;
  badge: string;
  title: string;
  subtitle: string;
  bullets: [string, string, string];
  cta: string;
  footer: string;
}

// Self-contained copy so Yandex builds tree-shake this component and never contain VK-only strings.
const VK_GATE_COPY: Record<SupportedLang, VkGateCopy> = {
  ru: {
    pageTitle: 'Лёд и Секунды — Вход через ВКонтакте',
    badge: 'ТОЛЬКО ВКОНТАКТЕ',
    title: 'Лёд и Секунды',
    subtitle:
      'Игра запускается внутри ВКонтакте — ваш аккаунт сохраняет карьеру, разряды ЕВСК, катки и рекорды.',
    bullets: [
      'Облачное сохранение карьеры и разрядов ЕВСК',
      'Дуэли с призраками друзей ВКонтакте',
      'Таблица рекордов игроков на аренах РФ и мира',
    ],
    cta: 'Войти через ВКонтакте',
    footer: 'Откроется официальная страница игры во ВКонтакте',
  },
  en: {
    pageTitle: 'Speed Skating Pro — Play on VK',
    badge: 'VK GAMES ONLY',
    title: 'Speed Skating Pro',
    subtitle:
      'This game runs inside VK so your account syncs career progress, EVSK ranks, stadiums, and records.',
    bullets: [
      'Cloud sync for career progress and EVSK ranks',
      'Friend ghost duels via VK invites',
      'Verified VK player leaderboards across world ovals',
    ],
    cta: 'Open in VK',
    footer: 'Opens the official game page on VK',
  },
  tr: {
    pageTitle: 'Speed Skating Pro — VK ile Giriş',
    badge: 'SADECE VK OYUNLARI',
    title: 'Speed Skating Pro',
    subtitle:
      'Bu oyun yalnızca VK içinde çalışır; hesabınız kariyerinizi, EVSK derecelerinizi ve rekorlarınızı korur.',
    bullets: [
      'Kariyer ve EVSK dereceleri için bulut kayıt',
      'VK arkadaş hayaletleriyle düello yarışları',
      'Dünya pistlerinde doğrulanmış liderlik tablosu',
    ],
    cta: 'VK ile Aç',
    footer: 'VK üzerindeki resmi oyun sayfasını açar',
  },
};

const LANG_OPTIONS: SupportedLang[] = ['ru', 'en', 'tr'];

function getFallbackVkUrl(): string {
  const configured = (import.meta.env.VITE_VK_APP_URL as string | undefined)?.trim();
  return configured || 'https://vk.com/games';
}

export const VkOnlyGate: React.FC = () => {
  const [lang, setLang] = useState<SupportedLang>(() => detectBrowserLang());
  const [vkUrl, setVkUrl] = useState<string>(() => {
    const appId = getCachedVkRuntimeConfig()?.vkAppId?.trim();
    if (appId && /^\d+$/.test(appId)) {
      return `https://vk.com/app${appId}`;
    }
    return getFallbackVkUrl();
  });
  const [iconVisible, setIconVisible] = useState<boolean>(true);

  const copy = VK_GATE_COPY[lang] ?? VK_GATE_COPY.ru;

  useEffect(() => {
    document.title = copy.pageTitle;
    document.documentElement.lang = lang;
  }, [copy.pageTitle, lang]);

  useEffect(() => {
    const existing = getCachedVkRuntimeConfig();
    if (existing?.vkAppId && /^\d+$/.test(existing.vkAppId.trim())) {
      setVkUrl(`https://vk.com/app${existing.vkAppId.trim()}`);
      return;
    }
    let active = true;
    void fetchVkRuntimeConfig().then((cfg) => {
      if (!active || !cfg?.vkAppId) return;
      const cleanId = cfg.vkAppId.trim();
      if (/^\d+$/.test(cleanId)) {
        setVkUrl(`https://vk.com/app${cleanId}`);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="vk-gate-backdrop" data-testid="vk-only-gate">
      <section className="vk-gate-card" aria-labelledby="vk-gate-heading">
        <div className="vk-gate-topbar">
          <span className="vk-gate-badge">{copy.badge}</span>
          <div className="vk-gate-langs" role="group" aria-label="Language">
            {LANG_OPTIONS.map((code) => (
              <button
                key={code}
                type="button"
                className={`vk-gate-lang-btn${lang === code ? ' active' : ''}`}
                onClick={() => setLang(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="vk-gate-hero">
          {iconVisible && (
            <div className="vk-gate-icon-wrap">
              <img
                src="./vk-icon-256.png"
                alt={copy.title}
                className="vk-gate-icon"
                onError={() => setIconVisible(false)}
              />
            </div>
          )}
          <div>
            <h1 id="vk-gate-heading" className="vk-gate-title">
              {copy.title}
            </h1>
            <p className="vk-gate-subtitle">{copy.subtitle}</p>
          </div>
        </div>

        <ul className="vk-gate-bullets">
          {copy.bullets.map((item) => (
            <li key={item} className="vk-gate-bullet">
              <span className="vk-gate-check" aria-hidden="true">
                ✓
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <a
          className="vk-gate-cta"
          href={vkUrl}
          target="_top"
          rel="noopener noreferrer"
          data-testid="vk-gate-login-btn"
        >
          <svg
            className="vk-gate-vk-mark"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <rect width="24" height="24" rx="6" fill="rgba(255,255,255,0.18)" />
            <path
              d="M12.78 16.5C7.86 16.5 5.05 13.13 4.93 7.5H7.4c.08 4.13 1.9 5.88 3.34 6.24V7.5h2.33v3.56c1.42-.15 2.91-1.78 3.41-3.56h2.33c-.39 2.21-2.01 3.84-3.16 4.51 1.15.54 2.98 1.96 3.68 4.49h-2.56c-.55-1.71-1.92-3.03-3.74-3.21v3.21h-.25Z"
              fill="#FFFFFF"
            />
          </svg>
          <span>{copy.cta}</span>
        </a>

        <p className="vk-gate-footer">{copy.footer}</p>
      </section>
    </main>
  );
};

export default VkOnlyGate;
