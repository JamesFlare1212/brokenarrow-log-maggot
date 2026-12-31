export type NetCapture = {
  id: number;
  time: number;
  from: number | null;
  to: number;
  team: number;
  score: number;
  fate: string;
  remaining: number;
  until?: number;
};

export type SupplyLink = {
  from: number;
  to: number;
  estimate: number;
  min: number;
  max: number;
  events?: NetCapture[];
};

export type DiagramData = {
  inputs: { id: number; given: number; received: number; consumed?: number }[];
  left: number[];
  right: number[];
  links: SupplyLink[];
};

export type SupplyTeam = DiagramData & {
  cost: number;
  captured: number;
  controller?: SupplyTeam;
  preferController?: boolean;
};

export type SupplyReport = {
  version: string;
  teams: SupplyTeam[];
  captures: NetCapture[];
};
