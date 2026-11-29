export * from './types';

export const COLAB_SCOPES = [
  'https://www.googleapis.com/auth/colaboratory',
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile'
];

export const REQUIRED_COLAB_SCOPE = 'https://www.googleapis.com/auth/colaboratory';
export const REQUIRED_VARIANT = 'VARIANT_GPU';
export const REQUIRED_ACCELERATOR = 'T4';
