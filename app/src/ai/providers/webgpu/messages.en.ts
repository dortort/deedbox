import type { Messages } from '../../../i18n/messages.ts';

export default {
  failed:
    'This device could not run the model. Its graphics memory may be too small, or in use by something else.',
  label: 'Model in this browser',
  noAdapter: 'This browser found no graphics processor that it can use for the model.',
  noHalfPrecision:
    'The graphics processor of this device cannot do the 16-bit arithmetic that the model needs.',
  noSpace: 'The model needs {size} of free space in this browser, and there is less.',
  noWebGpu: 'This browser has no WebGPU, which the model needs. A current Chrome or Edge has it.',
} as const satisfies Messages;
