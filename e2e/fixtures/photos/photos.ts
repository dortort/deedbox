import { join } from 'node:path';

const file = (name: string) => join(import.meta.dirname, name);

/** Drawn photos of the two pages of a tenancy agreement, each lying askew on a wooden table. */
export const agreement = [file('agreement-1.jpg'), file('agreement-2.jpg')];
/** One of a certificate on a checked cloth, seen from below. */
export const certificate = file('certificate.jpg');
