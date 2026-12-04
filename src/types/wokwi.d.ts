import type { DetailedHTMLProps, HTMLAttributes } from 'react';
import type {
  ArduinoUnoElement,
  LCD1602Element,
  PotentiometerElement,
  ResistorElement,
} from '@wokwi/elements';

type CustomElementProps<T extends HTMLElement> = DetailedHTMLProps<HTMLAttributes<T>, T> & {
  [key: string]: unknown;
};

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'wokwi-arduino-uno': CustomElementProps<ArduinoUnoElement>;
      'wokwi-lcd1602': CustomElementProps<LCD1602Element>;
      'wokwi-potentiometer': CustomElementProps<PotentiometerElement>;
      'wokwi-resistor': CustomElementProps<ResistorElement>;
    }
  }
}
