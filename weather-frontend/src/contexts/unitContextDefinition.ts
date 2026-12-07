import { createContext, useContext } from 'react';

export type TemperatureUnit = 'C' | 'F';

export interface UnitContextData {
  unit: TemperatureUnit;
  toggleUnit: () => void;
  formatTemp: (celsiusTemp: number) => string;
}

export const UnitContext = createContext<UnitContextData | undefined>(undefined);

export function useUnit() {
  const context = useContext(UnitContext);
  if (!context) {
    throw new Error('useUnit deve ser utilizado dentro de um UnitProvider');
  }
  return context;
}
