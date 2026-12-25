import type { Messages } from '../i18n/messages.ts';

export default {
  serviceElectricity: 'Electricity',
  serviceEnergy: 'Gas and electricity',
  serviceGas: 'Gas',
  serviceInternet: 'Internet',
  serviceMobile: 'Mobile phone',
  servicePhone: 'Home phone',
  serviceTelevision: 'Television',
  serviceWaste: 'Waste collection',
  serviceWater: 'Water',
  titleOf: '{type}, {who}',
  titleOfYear: '{type}, {who}, {year}',
  titleYear: '{type}, {year}',
} as const satisfies Messages;
