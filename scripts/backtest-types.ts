/** m/t: actual margin and total. pm/pt: expected. p: model home win. mk: market home win. cov/over: model; mcov/mover: market. */
export type Row = {
  id: string; season: number; m: number; t: number; pm: number; pt: number; p: number; mk: number | null;
  line: number | null; cov: number | null; mcov: number | null; tot: number | null; over: number | null; mover: number | null; lo: number; hi: number;
};
