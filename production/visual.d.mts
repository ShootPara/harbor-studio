export function pose(actor: {kind: string}, frame:number, fps?:number): {view:string};
export function cutoutAt(actor:{kind:string},view:string): Record<string,{src:string;x:number;y:number;tipX:number;tipY:number}>|null;
export function registerActions<T extends { id: string; kind: string }>(actor: T, fps?: number): T & {
  starterActions: Record<string, unknown>[];
  actionReadiness: { views: string[]; bakedFrames: number; articulated: boolean; confidence: string; gaps: string[] };
};
