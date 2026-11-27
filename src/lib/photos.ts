import { SERVICE_TEMPLATES } from '@/data/seed';

import type { ServiceCategory, ServiceItem } from './types';

/** Studio photos for every standard service (assets/images/services, 320x320). */
const SERVICE_PHOTOS: Record<string, number> = {
  wf: require('@/assets/images/services/wf.jpg'),
  wf_del: require('@/assets/images/services/wf_del.jpg'),
  wf_sep: require('@/assets/images/services/wf_sep.jpg'),
  dc_shirt: require('@/assets/images/services/dc_shirt.jpg'),
  dc_blouse: require('@/assets/images/services/dc_blouse.jpg'),
  dc_pants: require('@/assets/images/services/dc_pants.jpg'),
  dc_sweater: require('@/assets/images/services/dc_sweater.jpg'),
  dc_blazer: require('@/assets/images/services/dc_blazer.jpg'),
  dc_suit: require('@/assets/images/services/dc_suit.jpg'),
  dc_dress: require('@/assets/images/services/dc_dress.jpg'),
  dc_coat: require('@/assets/images/services/dc_coat.jpg'),
  dc_tie: require('@/assets/images/services/dc_tie.jpg'),
  ir_shirt: require('@/assets/images/services/ir_shirt.jpg'),
  ir_pants: require('@/assets/images/services/ir_pants.jpg'),
  ir_dress: require('@/assets/images/services/ir_dress.jpg'),
  ir_linen: require('@/assets/images/services/ir_linen.jpg'),
  bd_comf: require('@/assets/images/services/bd_comf.jpg'),
  bd_duvet: require('@/assets/images/services/bd_duvet.jpg'),
  bd_sheets: require('@/assets/images/services/bd_sheets.jpg'),
  bd_blanket: require('@/assets/images/services/bd_blanket.jpg'),
  bd_pillow: require('@/assets/images/services/bd_pillow.jpg'),
  sh_sneak: require('@/assets/images/services/sh_sneak.jpg'),
  sh_leather: require('@/assets/images/services/sh_leather.jpg'),
  sh_suede: require('@/assets/images/services/sh_suede.jpg'),
  al_hem: require('@/assets/images/services/al_hem.jpg'),
  al_zip: require('@/assets/images/services/al_zip.jpg'),
  al_button: require('@/assets/images/services/al_button.jpg'),
  al_waist: require('@/assets/images/services/al_waist.jpg'),
};

/** One representative photo per category, used for category tiles and custom services. */
export const CATEGORY_PHOTOS: Record<ServiceCategory, number> = {
  wash_fold: SERVICE_PHOTOS.wf,
  dry_clean: SERVICE_PHOTOS.dc_suit,
  iron: SERVICE_PHOTOS.ir_shirt,
  bedding: SERVICE_PHOTOS.bd_comf,
  shoes: SERVICE_PHOTOS.sh_sneak,
  alterations: SERVICE_PHOTOS.al_hem,
};

const BY_NAME = new Map(SERVICE_TEMPLATES.map((t) => [t.name.toLowerCase(), t.key]));

/**
 * Photo for a service: standard services match by id (demo laundries) or by name (services a
 * partner picked at sign-up); anything custom falls back to its category's photo.
 */
export function servicePhoto(s: Pick<ServiceItem, 'id' | 'name' | 'category'>): number {
  const suffix = s.id.split('_').slice(-2).join('_');
  const key = SERVICE_PHOTOS[suffix] ? suffix : SERVICE_PHOTOS[s.id.split('_').pop() ?? ''] ? s.id.split('_').pop()! : BY_NAME.get(s.name.trim().toLowerCase());
  return (key && SERVICE_PHOTOS[key]) || CATEGORY_PHOTOS[s.category];
}
