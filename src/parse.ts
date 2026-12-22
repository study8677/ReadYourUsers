// Commander calls option parsers as parser(value, previousValue). Passing
// parseInt directly makes the previous value (the default) act as the radix.
export const parseDecimalInt = (value: string): number => Number.parseInt(value, 10);
