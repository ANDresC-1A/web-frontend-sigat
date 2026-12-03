import type { Lot, LotControl, Trap, Application, Harvest, LotStatusSummary, HistoryEntry } from './models/types';

export interface ApiLot {
  lote_id: number; lote_codigo: string | null; lote_descripcion: string; lote_area: number | string; pred_id: number;
  pred_nombre: string; productor: string; cultivo: string | null; vigilancia_activa: boolean; trampas_vigentes: number;
  indicadores?: { escenario: Lot['scenario'] | null; trampas_leidas_periodo: number; ultima_visita: string | null;
    ultima_sincronizacion: string | null; tecnico_asignado: string | null; registros_sin_verificar: number;
    requiere_revision: boolean; cobertura: Lot['coverage']; codigos_trampa: string[] } | null;
}
export function lotFromApi(l: ApiLot): Lot {
  const i=l.indicadores;
  return { id:String(l.lote_id), name:l.lote_descripcion, shortName:l.lote_descripcion, farmId:String(l.pred_id),
    owner:l.productor, crop:l.cultivo ?? 'Sin definir', areaHa:Number(l.lote_area), scenario:i?.escenario ?? 'Sin revisar',
    status:l.vigilancia_activa?'Vigilancia activa':'Sin vigilancia activa', trapCodes:[i?.codigos_trampa[0] ?? '',i?.codigos_trampa.at(-1) ?? ''],
    trapsTotal:l.trampas_vigentes,trapsRead:i?.trampas_leidas_periodo ?? 0,lastVisit:i?.ultima_visita ?? null,
    lastSync:i?.ultima_sincronizacion ?? null,technician:i?.tecnico_asignado ?? null,unverified:i?.registros_sin_verificar ?? 0,
    needsReview:i?.requiere_revision?1:0, coverage:i?.cobertura ?? 'sin_visitar',shape:{x:0,y:0,w:0,h:0}, indicatorsAvailable:!!i };
}
export interface ApiTrap { tram_id:number;tram_codigo:string;lote_id:number|null;pred_id:number;tipo:Trap['type'];estado:string;
 longitud:number;latitud:number;atrayente?:string;dentro_del_lote?:boolean|null }
export function trapFromApi(t:ApiTrap):Trap {
  return {serverId:t.tram_id,code:t.tram_codigo,lotId:String(t.lote_id ?? ''),type:t.tipo,
    status:t.estado==='activo'?'Activa':t.estado==='inactivo'?'Inactiva':'En mantenimiento',attractant:t.atrayente,
    config:t.dentro_del_lote===false?'Revisar':'Correcta',sync:'Sincronizada',read:false,lastReadingCaptures:0,
    observedAt:'',x:0,y:0,longitude:Number(t.longitud),latitude:Number(t.latitud)};
}
export interface ApiSummary { lote_id:number;lote_descripcion:string;mtd:number|string|null;escenario:Lot['scenario']|null;
 umbral:number|string|null;concepto:string|null;periodo_actual:{peri_inicio?:string;peri_fin?:string}|null;
 ultima_visita:string|null;ultima_aplicacion:string|null;cosecha_esperada:string|null;ultima_cosecha:string|null;
 rendimiento_estimado:number|string|null;rendimiento_real:number|string|null;etapa:{derivada:string|null;declarada:string|null};
 hallazgos:number;lecturas:number;especimenes:number;serie:{peri_fin?:string;fecha?:string;label?:string;mtd?:number|null;valor?:number|null}[] }
export function controlFromApi(s:ApiSummary):LotControl {
  return {lotId:String(s.lote_id),mtd:s.mtd==null?null:Number(s.mtd),mtdPeriod:'Período informado por el servidor',
    exportThreshold:s.umbral==null?null:String(s.umbral),aptitudeConcept:s.concepto ?? 'No emitido',scenario:s.escenario ?? 'Sin revisar',
    scenarioLimit:0,series:s.serie.filter(p=>(p.mtd ?? p.valor)!=null).map(p=>({label:p.peri_fin ?? p.fecha ?? p.label ?? '',value:Number(p.mtd ?? p.valor)})),
    periodReadings:s.lecturas,specimens:s.especimenes,activeFindings:s.hallazgos,phenologicalStage:s.etapa.derivada ?? s.etapa.declarada,
    expectedHarvest:s.cosecha_esperada,expectedKg:s.rendimiento_estimado==null?null:Number(s.rendimiento_estimado),actualKg:s.rendimiento_real==null?null:Number(s.rendimiento_real)};
}
export function statusFromApi(s:ApiSummary,lot:Lot):LotStatusSummary {
  return {lot,situation:s.escenario ?? 'Sin definir',situationNote:'Situación calculada por el servidor',mtd:s.mtd==null?null:Number(s.mtd),
    mtdNote:s.mtd==null?'Sin índice oficial disponible':'Índice oficial',concept:s.concepto ?? 'No emitido',conceptNote:s.umbral==null?'Umbral pendiente de definición':'Concepto del servidor',
    stage:s.etapa.derivada ?? s.etapa.declarada ?? 'Sin definir',stageNote:'Etapa registrada',lastApplication:s.ultima_aplicacion ?? 'Sin registro',lastApplicationNote:'Último autorreporte',
    harvest:s.cosecha_esperada ?? 'Sin registro',harvestNote:'Fecha esperada',findings:String(s.hallazgos),findingsNote:'Hallazgos registrados',timeline:[]};
}
export interface ApiApplication {apli_registro_id:string;apli_version:number;lote_id:number;lote_descripcion:string;t_observacion:string;producto:string;
 apli_dosis:string|number;dosis_unidad:string;apli_area_tratada:string|number;area_unidad:string;responsable:string|null;apli_observaciones:string|null;anulada:boolean}
export const applicationFromApi=(a:ApiApplication):Application=>({id:a.apli_registro_id,version:a.apli_version,lotId:String(a.lote_id),lotLabel:a.lote_descripcion,
 at:a.t_observacion,product:a.producto,dose:`${a.apli_dosis} ${a.dosis_unidad}`,areaHa:a.area_unidad==='ha'?Number(a.apli_area_tratada):undefined,responsible:a.responsable ?? undefined,note:a.apli_observaciones ?? undefined});
export interface ApiHarvest {cose_registro_id:string;cose_version:number;lote_id:number;lote_descripcion:string;cose_fecha_esperada:string;cose_volumen_esperado:number|string;
 cose_fecha_real:string|null;cose_volumen_real:number|string|null;unidad:string;anulada:boolean}
export const harvestFromApi=(h:ApiHarvest):Harvest=>({recordId:h.cose_registro_id,version:h.cose_version,lotId:String(h.lote_id),lotLabel:h.lote_descripcion,expectedDate:h.cose_fecha_esperada,
 expectedKg:Number(h.cose_volumen_esperado),actualDate:h.cose_fecha_real ?? undefined,actualKg:h.cose_volumen_real==null?undefined:Number(h.cose_volumen_real),unit:h.unidad,source:'Autoreporte'});
export interface ApiActivity {registro_id:string;lote_id:number;t_observacion:string;tipo:string;titulo:string;detalle:string|null;autor:string;rol_autor:string;linaje:string}
export const historyFromApi=(r:ApiActivity):HistoryEntry=>({id:r.registro_id,lotId:String(r.lote_id),at:r.t_observacion,type:r.tipo==='aplicacion'?'Aplicación':r.tipo==='cosecha'?'Cosecha':'Inspección',
 user:r.rol_autor==='PRODUCTOR'?'Productor':r.rol_autor==='AGRONOMO_SUPERVISOR'?'Agrónomo':'Técnico',detail:[r.titulo,r.detalle].filter(Boolean).join(' · ')});

/** Fecha de calendario de Colombia, sin depender de la zona horaria del navegador. */
export function observationAt(day:string):string {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Indica una fecha válida.');
  return `${day}T12:00:00-05:00`;
}
