import { z } from 'zod';

export const SocialProfileSchema = z.enum([
  'shared-vertical',
  'standard-landscape',
  'youtube-shorts',
  'instagram-reels',
  'tiktok',
  'linkedin-feed',
]);
export const SubtitleModeSchema = z.enum(['burn', 'srt', 'both']);
export type SocialProfileId = z.infer<typeof SocialProfileSchema>;
export type SubtitleMode = z.infer<typeof SubtitleModeSchema>;

const portraitGuide = { left: 0.1, right: 0.18, top: 0.14, bottom: 0.3 };
const feedGuide = { left: 0.1, right: 0.1, top: 0.14, bottom: 0.23 };
const landscapeGuide = { left: 0.05, right: 0.05, top: 0.05, bottom: 0.08 };
export const landscapeMaster = {
  width: 1920,
  height: 1080,
  fps: 30,
  loudness: -14,
  color: 'bt709',
} as const;
export const SOCIAL_CATALOG = {
  revision: '2026-12-17.1',
  checkedOn: '2026-12-08',
  master: { width: 1080, height: 1920, fps: 30, loudness: -14, color: 'bt709' },
  guides: { portrait: portraitGuide, feed: feedGuide, landscape: landscapeGuide, estimate: true },
  profiles: {
    'shared-vertical': {
      label: 'Shared Vertical',
      ratios: ['9:16'],
      cover: 'jpeg',
      coverAspect: 9 / 16,
      sources: ['https://support.google.com/youtube/answer/1722171'],
      review: 'Confirm the actual posting surface before publishing.',
    },
    'standard-landscape': {
      label: 'Standard 16:9',
      master: landscapeMaster,
      ratios: ['16:9'],
      cover: 'jpeg',
      coverAspect: 16 / 9,
      sources: [],
      review: 'Review the complete widescreen edit and check any destination-specific limits.',
    },
    'youtube-shorts': {
      label: 'YouTube Shorts',
      ratios: ['9:16', '1:1'],
      cover: 'frame',
      coverAspect: 9 / 16,
      maxDuration: 180,
      sources: [
        'https://support.google.com/youtube/answer/15424877',
        'https://support.google.com/youtube/answer/10343433',
      ],
      review: 'Select the saved cover frame in the YouTube app.',
    },
    'instagram-reels': {
      label: 'Instagram Reels',
      ratios: ['9:16'],
      cover: 'jpeg',
      coverAspect: 3 / 4,
      sources: [
        'https://help.instagram.com/1038071743007909',
        'https://github.com/fbsamples/reels_publishing_apis/tree/main/insta_reels_publishing_api_sample',
        'https://buffer.com/resources/instagram-image-size/',
      ],
      review: 'Check the profile-grid crop and your account’s current organic upload limits.',
    },
    tiktok: {
      label: 'TikTok',
      ratios: ['9:16'],
      cover: 'frame',
      coverAspect: 9 / 16,
      sources: [
        'https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide',
        'https://support.tiktok.com/en/using-tiktok/creating-videos/editing-posting-and-deleting',
      ],
      review: 'Confirm your account’s duration limit and select the cover frame in the TikTok app.',
    },
    'linkedin-feed': {
      label: 'LinkedIn Feed',
      ratios: ['9:16', '4:5'],
      cover: 'jpeg',
      coverAspect: 4 / 5,
      minDuration: 3,
      maxDuration: 900,
      sources: [
        'https://www.linkedin.com/help/linkedin/answer/a7494039',
        'https://www.linkedin.com/help/linkedin/answer/a6832141',
      ],
      review: 'Review both feed and full-screen crops. The three-second minimum is for desktop.',
    },
  },
} as const;

// The canvas builder rounds to even dimensions for H.264.
export function isStandardLandscape(width: number, height: number) {
  return width > height && Math.abs(width - (height * 16) / 9) <= 1.000001;
}

export function socialGuide(width: number, height: number) {
  if (width > height) return landscapeGuide;
  return height / width > 1.5 ? portraitGuide : feedGuide;
}
