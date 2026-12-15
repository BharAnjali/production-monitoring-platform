import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
/** Opens a route to unauthenticated callers (every route is protected by default). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
