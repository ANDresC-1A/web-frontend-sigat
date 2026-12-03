import { describe,it,expect,vi,beforeEach } from 'vitest';
const mocks=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),put:vi.fn()}));
vi.mock('./client',()=>({http:mocks,tokenStore:{},deviceStore:{},ApiError:class extends Error {status=500;}}));
import {httpProducer,httpProgram} from './repositories';
const application={apli_registro_id:'registro',apli_version:1,lote_id:22,lote_descripcion:'Norte',t_observacion:'2026-12-01T17:00:00Z',producto:'Producto',apli_dosis:'1.5',dosis_unidad:'mL/L',apli_area_tratada:'1',area_unidad:'ha',responsable:'Ana',apli_observaciones:null,anulada:false};
describe('envío y paginación de autorreportes',()=>{
 beforeEach(()=>vi.clearAllMocks());
 it('envía IDs de unidad, dosis numérica y fecha con zona, conservando el ID para reintentar',async()=>{
  mocks.post.mockResolvedValue(application);
  const input={registrationId:'registro',lotId:'22',at:'2026-12-01',product:'Producto',dose:'1.5',doseValue:1.5,doseUnitId:3,areaUnitId:2,areaHa:1,responsible:'Ana'};
  await httpProducer.registerApplication(input);await httpProducer.registerApplication(input);
  expect(mocks.post.mock.calls[0]).toEqual(['/aplicaciones',expect.objectContaining({apli_registro_id:'registro',lote_id:22,apli_dosis:1.5,apli_dosis_uni_id:3,apli_area_uni_id:2,t_observacion:'2026-12-01T12:00:00-05:00'})]);
  expect(mocks.post.mock.calls[1][1].apli_registro_id).toBe('registro');
 });
 it('recorre el cursor y no devuelve versiones anuladas',async()=>{
  mocks.get.mockResolvedValueOnce({items:[application],siguiente:'pagina2'}).mockResolvedValueOnce({items:[{...application,anulada:true}],siguiente:null});
  expect(await httpProducer.applications()).toHaveLength(1);
  expect(mocks.get.mock.calls[1]).toEqual(['/aplicaciones',{cursor:'pagina2'}]);
 });
 it('completar cosecha crea una versión del registro existente',async()=>{
  mocks.post.mockResolvedValue({cose_registro_id:'cosecha',cose_version:2,lote_id:22,lote_descripcion:'Norte',cose_fecha_esperada:'2026-12-01',cose_volumen_esperado:0,cose_fecha_real:'2026-12-01',cose_volumen_real:0,unidad:'kg'});
  await httpProducer.saveHarvest({lotId:'22',recordId:'cosecha',version:1,unitId:1,expectedDate:'2026-12-01',expectedKg:0,actualDate:'2026-12-01',actualKg:0});
  expect(mocks.post.mock.calls[0]).toEqual(['/cosechas/cosecha/versiones',expect.objectContaining({accion:'corregir',version_esperada:1,cambios:expect.objectContaining({cose_volumen_real:0})})]);
 });
});
describe('edición de catálogos',()=>{
 beforeEach(()=>vi.clearAllMocks());
 it('conserva el ID y los atributos exigidos por el contrato al reemplazar valores',async()=>{
  mocks.put.mockResolvedValue({codigo:'atrayente',titulo:'Atrayentes',editable:true,total_items:2,resumen:'2 valores'});
  await httpProgram.saveCatalogItems('atrayente',[
    {id:9,descripcion:'  Proteína  ',codigo:'PRO',activo:true,atributos:{atra_vida_util_dias:30}},
    {id:null,descripcion:'Nuevo',codigo:null,activo:true,atributos:{}},
  ]);
  expect(mocks.put).toHaveBeenCalledWith('/catalogos/atrayente',{items:[
    {id:9,descripcion:'Proteína',codigo:'PRO',activo:true,atributos:{atra_vida_util_dias:30}},
    {id:null,descripcion:'Nuevo',codigo:null,activo:true,atributos:{}},
  ]});
 });
});
