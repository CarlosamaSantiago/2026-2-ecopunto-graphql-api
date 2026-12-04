import { registerEnumType } from '@nestjs/graphql';
/** Origen de un movimiento de EcoPuntos (historial del perfil). */
export enum EcoPointTransactionType {
  PICKUP = 'PICKUP', // Recolección a domicilio completada (+)
  DROP_OFF = 'DROP_OFF', // Entrega en punto (+)
  REDEMPTION = 'REDEMPTION', // Canje de cupón (-)
  ADJUSTMENT = 'ADJUSTMENT', // Ajuste manual del admin (+/-)
}

/**
 * Niveles por EcoPuntos acumulados (pantalla "Mis recompensas").
 * Ordenados de menor a mayor.
 */
export const ECO_LEVELS = [
  { name: 'Semilla', minPoints: 0 },
  { name: 'Brote', minPoints: 300 },
  { name: 'Guardián verde', minPoints: 1000 },
  { name: 'Héroe del planeta', minPoints: 1500 },
] as const;
// impacto ambiental ("Mis recompensas")
export const BAGS_PER_PICKUP_QUANTITY: Record<string, number> = {
  ONE_BAG: 1,
  TWO_THREE_BAGS: 2.5,
  MORE_THAN_THREE: 4,
};

// unidades por bolsa segun el slug de la categoria (pilas, litros, aparatos)
export const UNITS_PER_BAG: Record<string, number> = {
  pilas: 20,
  aceite: 1,
  electronicos: 2,
};

// 1 litro de aceite puede contaminar 40.000 L de agua
export const WATER_LITERS_PER_OIL_LITER = 40_000;

// alfabeto de los codigos de canje (sin 0/O ni 1/I para no confundir)
export const REDEMPTION_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Registro para que GraphQL conozca los enums
registerEnumType(EcoPointTransactionType, { name: 'EcoPointTransactionType' });
