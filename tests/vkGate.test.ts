import { describe, expect, it } from 'vitest';
import {
  isLocalDevHost,
  isVkMobileNativePlatform,
  parseVkGateParams,
  shouldBlockVkAccess,
  shouldCheckRuntimeGate,
} from '../src/sdk/vkGate';

describe('VkOnlyGate rules', () => {
  it('always recognizes localhost and loopback addresses', () => {
    expect(isLocalDevHost('')).toBe(true);
    expect(isLocalDevHost('localhost')).toBe(true);
    expect(isLocalDevHost('127.0.0.1')).toBe(true);
    expect(isLocalDevHost('::1')).toBe(true);
    expect(isLocalDevHost('sk-game.pblaze.ru')).toBe(false);
    expect(isLocalDevHost('sk-test.pblaze.ru')).toBe(false);
  });

  it('never blocks Yandex builds or localhost dev servers', () => {
    expect(
      shouldCheckRuntimeGate({
        buildPlatform: 'yandex',
        hostname: 'sk-game.pblaze.ru',
        search: '',
        hash: '',
        inIframe: false,
      })
    ).toBe(false);

    expect(
      shouldBlockVkAccess({
        buildPlatform: 'yandex',
        hostname: 'sk-game.pblaze.ru',
        search: '',
        hash: '',
        inIframe: false,
        allowDirectAccess: false,
      })
    ).toBe(false);

    expect(
      shouldCheckRuntimeGate({
        buildPlatform: 'vk',
        hostname: '127.0.0.1',
        search: '',
        hash: '',
        inIframe: false,
      })
    ).toBe(false);

    expect(
      shouldBlockVkAccess({
        buildPlatform: 'vk',
        hostname: 'localhost',
        search: '',
        hash: '',
        inIframe: false,
        allowDirectAccess: false,
      })
    ).toBe(false);
  });

  it('blocks direct browser visits to prod sk-game.pblaze.ru and forged desktop URLs outside iframe', () => {
    expect(
      shouldCheckRuntimeGate({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '',
        hash: '',
        inIframe: false,
      })
    ).toBe(true);

    expect(
      shouldBlockVkAccess({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '',
        hash: '',
        inIframe: false,
        allowDirectAccess: false,
      })
    ).toBe(true);

    // Fail-closed if /sk-runtime.json fetch failed (allowDirectAccess undefined)
    expect(
      shouldBlockVkAccess({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '',
        hash: '',
        inIframe: false,
      })
    ).toBe(true);

    // Forged desktop_web URL opened directly outside an iframe
    expect(
      shouldBlockVkAccess({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '?vk_app_id=999&vk_user_id=42&vk_platform=desktop_web&sign=abc',
        hash: '',
        inIframe: false,
        allowDirectAccess: false,
      })
    ).toBe(true);
  });

  it('allows Authelia-protected staging direct access when allowDirectAccess=true', () => {
    expect(
      shouldBlockVkAccess({
        buildPlatform: 'vk',
        hostname: 'sk-test.pblaze.ru',
        search: '',
        hash: '',
        inIframe: false,
        allowDirectAccess: true,
      })
    ).toBe(false);
  });

  it('allows legitimate VK web iframe and VK mobile native WebView launches', () => {
    expect(
      shouldCheckRuntimeGate({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '?vk_app_id=999&vk_user_id=42&vk_platform=desktop_web&sign=sig',
        hash: '',
        inIframe: true,
      })
    ).toBe(false);

    expect(
      shouldBlockVkAccess({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '?vk_app_id=999&vk_user_id=42&vk_platform=desktop_web&sign=sig',
        hash: '',
        inIframe: true,
        allowDirectAccess: false,
      })
    ).toBe(false);

    expect(isVkMobileNativePlatform('mobile_android')).toBe(true);
    expect(isVkMobileNativePlatform('mobile_iphone')).toBe(true);
    expect(isVkMobileNativePlatform('desktop_web')).toBe(false);

    expect(
      shouldCheckRuntimeGate({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '?vk_app_id=999&vk_user_id=42&vk_platform=mobile_android&sign=sig',
        hash: '',
        inIframe: false,
      })
    ).toBe(false);

    expect(
      shouldBlockVkAccess({
        buildPlatform: 'vk',
        hostname: 'sk-game.pblaze.ru',
        search: '',
        hash: '#/play?vk_app_id=999&vk_user_id=42&vk_platform=mobile_iphone&sign=sig',
        inIframe: false,
        allowDirectAccess: false,
      })
    ).toBe(false);

    const parsed = parseVkGateParams('', '#/?vk_user_id=7&sign=xyz&vk_platform=mobile_iphone');
    expect(parsed.hasVkSignedParams).toBe(true);
    expect(parsed.vkPlatform).toBe('mobile_iphone');
  });
});
