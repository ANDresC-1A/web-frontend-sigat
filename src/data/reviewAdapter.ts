import type { FieldRecord } from './models/types';
export interface ApiRevision {
 visi_id:string;tecnico:string;observada_el:string;recibida_el:string;lotes:string[];estado_revision:string;motivo_revision:string|null;advertencias:string[];
 lecturas:{lect_registro_id:string;lect_version:number;tram_codigo:string;lote_id:number|null;lect_especimenes:number|null;lect_leida?:boolean;t_observacion:string;t_sincronizacion:string;estado_revision:string;lect_motivo_correccion?:string|null;motivo_correccion?:string|null}[];
 versiones?:{registro_id:string;versiones:{version:number;accion:string;t_sincronizacion:string;motivo:string|null;valores:{lect_especimenes?:number}}[]}[];
}
const state=(s:string):FieldRecord['state']=>({sin_verificar:'Sin verificar',confirmado:'Confirmado',corregido:'Corregido',rechazado:'Rechazado',autorreporte:'Autoreporte',en_revision:'Sin verificar',aceptada:'Confirmado'} as const)[s as 'sin_verificar'] ?? 'Sin verificar';
export function revisionFromApi(v:ApiRevision):FieldRecord[] {
 return v.lecturas.map(l=>({id:`${v.visi_id}~${l.lect_registro_id}`,visitId:v.visi_id,observedAt:l.t_observacion,type:'Inspección',
 detail:`Lectura de ${l.tram_codigo}`,lotId:l.lote_id==null?null:String(l.lote_id),lotLabel:v.lotes.join(', '),user:'Técnico',userName:v.tecnico,
 state:state(l.estado_revision),read:l.lect_leida,trapCode:l.tram_codigo,captures:l.lect_especimenes ?? undefined,receivedAt:l.t_sincronizacion,
 warning:v.advertencias.join(' · ') || undefined,reviewReason:l.motivo_correccion ?? v.motivo_revision ?? undefined,
 versions:(v.versiones?.find(r=>r.registro_id===l.lect_registro_id)?.versiones ?? []).map(r=>({v:r.version,label:r.accion,at:r.t_sincronizacion,captures:r.valores.lect_especimenes,reason:r.motivo ?? undefined}))}));
}
