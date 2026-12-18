import { describe, expect, it } from 'vitest';
import { isAllowedGoogleImageUrl, isCredentialedGoogleImageUrl } from './imageHosts';
import { safeSetHtml } from './sanitize';

describe('image host privacy allowlist', () => {
  it('allows only HTTPS Google image domains', () => {
    expect(isAllowedGoogleImageUrl('https://lh3.googleusercontent.com/img1')).toBe(true);
    expect(isAllowedGoogleImageUrl('https://yt3.ggpht.com/avatar')).toBe(true);
    expect(isAllowedGoogleImageUrl('https://encrypted-tbn0.gstatic.com/images?q=tbn:abc')).toBe(true);

    expect(isAllowedGoogleImageUrl('http://lh3.googleusercontent.com/img1')).toBe(false);
    expect(isAllowedGoogleImageUrl('https://googleusercontent.com/image_agent_tag_123')).toBe(false);
    expect(isAllowedGoogleImageUrl('https://cdn.example.com/pixel.png')).toBe(false);
    expect(isAllowedGoogleImageUrl('https://lh3.googleusercontent.com.evil.com/x.png')).toBe(false);
    expect(isAllowedGoogleImageUrl('javascript:alert(1)')).toBe(false);
  });

  it('limits credentialed fetches to googleusercontent.com and ggpht.com only', () => {
    expect(isCredentialedGoogleImageUrl('https://lh3.googleusercontent.com/img1')).toBe(true);
    expect(isCredentialedGoogleImageUrl('https://ci3.ggpht.com/img2')).toBe(true);
    expect(isCredentialedGoogleImageUrl('https://encrypted-tbn0.gstatic.com/images?q=tbn:abc')).toBe(false);
    expect(isCredentialedGoogleImageUrl('https://cdn.example.com/pixel.png')).toBe(false);
  });

  it('strips non-Google images and enforces referrerpolicy=no-referrer in safeSetHtml', async () => {
    const div = document.createElement('div');
    await safeSetHtml(
      div,
      '<p>Hi</p>' +
        '<img src="https://tracker.example.com/beacon.gif" alt="Beacon">' +
        '<img src="https://lh3.googleusercontent.com/photo" alt="Photo">',
    );

    const imgs = div.querySelectorAll('img');
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute('src')).toBe('https://lh3.googleusercontent.com/photo');
    expect(imgs[0].getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(div.textContent).toContain('[Image: Beacon]');
  });
});
