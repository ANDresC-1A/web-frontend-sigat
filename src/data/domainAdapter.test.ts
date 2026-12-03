import { describe,it,expect } from 'vitest';
import { lotFromApi,trapFromApi,harvestFromApi,observationAt } from './domainAdapter';
describe('contratos del servidor',()=>{
 it('conserva la identidad de lote y finca y distingue indicadores ausentes',()=>{
   const lot=lotFromApi({lote_id:81,pred_id:12,lote_codigo:'A',lote_descripcion:'Norte',lote_area:'2.34',pred_nombre:'Finca',productor:'Ana',cultivo:null,vigilancia_activa:false,trampas_vigentes:3,indicadores:null});
   expect(lot).toMatchObject({id:'81',farmId:'12',name:'Norte',areaHa:2.34,trapsTotal:3,indicatorsAvailable:false});
 });
 it('mantiene coordenadas reales y el ID del lote de la trampa',()=>{
   expect(trapFromApi({tram_id:40,tram_codigo:'54125-A-101',lote_id:81,pred_id:12,tipo:'Jackson',estado:'activo',longitud:-72.4,latitud:7.9})).toMatchObject({serverId:40,lotId:'81',longitude:-72.4,latitude:7.9,status:'Activa'});
 });
 it('conserva identidad y versión de cosecha, incluido volumen cero',()=>{
   expect(harvestFromApi({cose_registro_id:'registro',cose_version:2,lote_id:81,lote_descripcion:'Norte',cose_fecha_esperada:'2026-12-01',cose_volumen_esperado:'0',cose_fecha_real:'2026-12-01',cose_volumen_real:'0',unidad:'kg',anulada:false})).toMatchObject({recordId:'registro',version:2,expectedKg:0,actualKg:0,unit:'kg'});
 });
 it('envía una fecha con zona horaria definida',()=>{
   expect(observationAt('2026-12-01')).toBe('2026-12-01T12:00:00-05:00');
   expect(()=>observationAt('ayer')).toThrow();
 });
});
