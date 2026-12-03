import type { InspectionProgram } from './models/types';
export interface ApiProgram {
 prog_id:number;pred_id:number;prog_version:number;vigente_desde:string;vigente_hasta:string|null;ciclo_inicio:string|null;ciclo_fin:string|null;
 periodo_lectura_dias:number;distancia_min_trampas_m:number;reti_id:number|null;resolucion_reticula_m:number|null;proveedor_imagen:string|null;
 umbral_exportacion_mtd:number|string|null;norma:{norm_id:number}|null;criterios_bpa:number[];
 escenarios:{esce_id:number;descripcion:string;mtd_desde:number|string;mtd_hasta:number|string|null}[];
}
export function programFromApi(p:ApiProgram,farm:string):InspectionProgram {
 return {api:p,farm,version:p.prog_version,since:p.vigente_desde,readingPeriodDays:p.periodo_lectura_dias,minTrapDistanceM:p.distancia_min_trampas_m,
 inspectionCycle:[p.ciclo_inicio,p.ciclo_fin].filter(Boolean).join(' a ') || 'Sin definir',verification:'Advertencia, no bloquea',resolution:p.resolucion_reticula_m==null?'Sin retícula':`${p.resolucion_reticula_m} m`,
 imageProvider:p.proveedor_imagen ?? '',scenarios:p.escenarios.map(s=>({name:s.descripcion,from:String(s.mtd_desde),to:s.mtd_hasta==null?'':String(s.mtd_hasta)})),
 exportThreshold:p.umbral_exportacion_mtd==null?'':String(p.umbral_exportacion_mtd),history:`Versión ${p.prog_version} · ${p.vigente_desde}`};
}
export function programRequest(p:InspectionProgram,since:string) {
 const original=p.api;
 if(!original) throw new Error('Vuelve a cargar el programa antes de guardar.');
 return {vigente_desde:since,periodo_lectura_dias:p.readingPeriodDays,distancia_min_trampas_m:p.minTrapDistanceM,reti_id:original.reti_id,
 ciclo_inicio:original.ciclo_inicio,ciclo_fin:original.ciclo_fin,proveedor_imagen:p.imageProvider || null,umbral_exportacion_mtd:p.exportThreshold.trim()?Number(p.exportThreshold):null,
 norm_id:original.norma?.norm_id ?? null,criterios_bpa:original.criterios_bpa,escenarios:p.scenarios.map((s,i)=>({esce_id:original.escenarios[i].esce_id,mtd_desde:Number(s.from),mtd_hasta:s.to.trim()?Number(s.to):null})),motivo_cambio:'Actualización del programa de inspección desde la web'};
}
