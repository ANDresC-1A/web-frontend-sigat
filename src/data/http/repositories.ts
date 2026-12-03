import { programFromApi,programRequest,type ApiProgram } from '../programAdapter';
import { revisionFromApi,type ApiRevision } from '../reviewAdapter';
import { farmSelectionOwner, selectedFarmId } from '../farmSelection';
import { lotFromApi, trapFromApi, controlFromApi, statusFromApi, applicationFromApi, harvestFromApi, historyFromApi, observationAt, type ApiLot, type ApiTrap, type ApiSummary, type ApiApplication, type ApiHarvest, type ApiActivity } from '../domainAdapter';
/**
 * Implementación HTTP de los contratos de `repositories/contracts.ts` contra `sigat-durazno-api`.
 * Las reglas de negocio (motivo ≥ 10 caracteres, paridad RN-005, versiones de corrección…)
 * las aplica el backend; las pantallas además validan antes de enviar.
 *
 * Los adaptadores traducen los campos de la API y recorren su paginación.
 * Los indicadores sin definición oficial permanecen sin dato; no se calculan reglas MTD en React.
 * La edición de catálogos y los archivos dependen de sus módulos del backend.
 */
import type {
  AuthRepository, LotRepository, ReviewRepository, PlanningRepository, ProducerRepository, AdminRepository, ProgramRepository, NotificationRepository,
} from '../repositories/contracts';
import type {
  SessionUser, Role, UserRole, NewUserInput, UpdateUserInput, Farm,
  AppNotification, AppUser, Option, DeletePreview, DeleteResult, AuditEntry, CatalogCard, CatalogItem,
} from '../models/types';
import { env } from '@/config/env';
import { http, tokenStore, deviceStore, ApiError } from './client';
import { API } from './endpoints';
import { planningFromApi, planningRequest, type ApiPlanning } from '../planningAdapter';
import { geographyRepository } from '../geographyRepository';

type ProducerHistoryRow = Awaited<ReturnType<ProducerRepository['history']>>[number];

/* ------------------------------------------------------------------ autenticación */
/** `UsuarioSesion` del backend (GET /auth/sesion y `user` del login). */
interface ApiUsuarioSesion {
  id: number;
  nombre: string;
  iniciales: string;
  usuario: string;
  correo: string | null;
  rol: 'ADMINISTRADOR' | 'AGRONOMO_SUPERVISOR' | 'TECNICO' | 'PRODUCTOR';
  rol_descripcion: string;
  predio_etiqueta: string | null;
  requiere_cambio_contrasena: boolean;
}
/** `RespuestaLogin` del backend. En la web `token_refresco` es null: viaja en una cookie HttpOnly. */
interface ApiRespuestaLogin { token: string; expira_en: number; disp_id: string; user: ApiUsuarioSesion }

const ROLES: Record<ApiUsuarioSesion['rol'], { role: Role; label: string } | null> = {
  ADMINISTRADOR: { role: 'ADMIN', label: 'Administrador' },
  AGRONOMO_SUPERVISOR: { role: 'AGRONOMO', label: 'Agrónomo' },
  PRODUCTOR: { role: 'PRODUCTOR', label: 'Productor' },
  TECNICO: null, // el técnico solo usa la app móvil (el backend ya lo rechaza con ROL_SOLO_MOVIL)
};

/** Traduce la sesión del backend al `SessionUser` que usan las pantallas. */
export function toSessionUser(u: ApiUsuarioSesion): SessionUser {
  const r = ROLES[u.rol];
  if (!r) throw new ApiError('Este rol no tiene acceso a la versión web. Usa la aplicación móvil.', 403);
  farmSelectionOwner(String(u.id));
  return {
    id: String(u.id),
    name: u.nombre,
    initials: u.iniciales,
    role: r.role,
    roleLabel: r.label,
    email: u.correo ?? u.usuario,
    farmLabel: u.predio_etiqueta ? `${r.label} · ${u.predio_etiqueta}` : undefined,
  };
}

export const httpAuth: AuthRepository = {
  async login(identifier, password, remember = false) {
    const disp = deviceStore.get();
    const r = await http.post<ApiRespuestaLogin>(API.auth.login, {
      usuario: identifier.trim(),
      contrasena: password,
      cliente: 'web',
      recordar: remember,
      dispositivo: { plataforma: 'otro', disp_id: disp ?? undefined, version_app: `web ${env.appVersion}`, nombre: 'Navegador web' },
    }, { auth: false });
    if (!r?.token || !r.user) throw new ApiError('El servidor no devolvió una sesión válida.', 500, r);
    const user = toSessionUser(r.user);
    tokenStore.set(r.token);
    if (r.disp_id) deviceStore.set(r.disp_id);
    return user;
  },
  async logout() {
    try { if (tokenStore.get()) await http.post(API.auth.logout); } catch { /* la sesión se cierra igual en el cliente */ }
    tokenStore.clear();
  },
  async current() {
    // Sin token guardado se intenta renovar con la cookie (sesión «recordada» tras cerrar el navegador).
    if (!tokenStore.get() && !(await http.refreshSession())) return null;
    try { return toSessionUser(await http.get<ApiUsuarioSesion>(API.auth.me)); }
    catch (e) { if (e instanceof ApiError && (e.status === 401 || e.status === 403)) { tokenStore.clear(); return null; } throw e; }
  },
  async requestPasswordReset(identifier) {
    await http.post(API.auth.passwordReset, { identificador: identifier.trim() }, { auth: false });
  },
  async dataAsOf() {
    const r = await http.get<{ datos_al: string }>(API.auth.home);
    return r.datos_al;
  },
};

/* ------------------------------------------------------------------ paginación */
/** Respuesta paginada del backend: `{items, siguiente}` (cursor opaco). */
interface ApiPagina<T> { items: T[]; siguiente: string | null }
/** Recorre todas las páginas (el backend devuelve hasta 200 por página). */
async function todas<T>(path: string, query: Record<string, string | number | boolean | undefined> = {}): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const r = await http.get<ApiPagina<T>>(path, { ...query, cursor });
    out.push(...(r?.items ?? []));
    if (!r?.siguiente) return out;
    if(r.siguiente===cursor) throw new Error('El servidor repitió el cursor de paginación.');
    cursor = r.siguiente;
  }
  throw new Error('La consulta supera el máximo de páginas permitido. Acota los filtros.');
}

/* ------------------------------------------------------------------ predio */
/** `PredioAccesible` de GET /yo/predios. */
interface ApiPredioAccesible { pred_id: number; pred_nombre: string; origen: 'asignacion' | 'propietario' | 'global' }
/** Lo que /yo/predios no trae (extensión, lotes…) queda en null y la pantalla muestra «Sin definir». */
export const toFarm = (p: ApiPredioAccesible): Farm => ({ id: String(p.pred_id), name: p.pred_nombre, extensionHa: null, lotCount: null });

/** El predio de trabajo: el primero de los que el usuario tiene acceso. */
async function currentFarm(): Promise<Farm> {
  const farms = await http.get<ApiPredioAccesible[]>(API.farm);
  if (!farms?.length) throw new ApiError('No tienes predios asignados. Pide al administrador que te asigne uno.', 404);
  return toFarm(farms.find(f=>String(f.pred_id)===selectedFarmId()) ?? farms[0]);
}

/* ------------------------------------------------------------------ lotes y trampas */
export const httpLots: LotRepository = {
  farm: currentFarm,
  list: async () => (await http.get<ApiLot[]>(API.lots, { incluir: 'indicadores',pred_id:(await currentFarm()).id })).map(lotFromApi),
  get: async id => lotFromApi(await http.get<ApiLot>(API.lot(id))),
  control: async id => controlFromApi(await http.get<ApiSummary>(API.lotControl(id))),
  traps: async lotId => (await http.get<ApiTrap[]>(API.traps, { lote_id: lotId })).map(trapFromApi),
  recentActivity: async lotId => (await http.get<{tipo:string;texto:string;t:string}[]>(API.lotActivity(lotId))).map(r=>({kind:({sincronizacion:'sync',visita:'visit',lectura:'reading',aplicacion:'application'} as const)[r.tipo as 'visita'] ?? 'visit',text:r.texto,at:r.t})),
  history: async lotId => (await todas<ApiActivity>(API.lotHistory(lotId))).map(historyFromApi),
  async createTrap(input) {
    const [types,attrs]=await Promise.all([http.get<ApiItemCatalogo[]>('/catalogos/tipo_trampa'),http.get<ApiItemCatalogo[]>('/catalogos/atrayente')]);
    const type=types.find(t=>t.descripcion===input.type); const attr=attrs.find(t=>t.descripcion===input.attractant);
    if(!type || !attr || !input.technicianId || !input.vigilanceId || input.longitude==null || input.latitude==null) throw new Error('Completa catálogos, responsable y ubicación.');
    const created=await http.post<ApiTrap>(API.traps,{tram_codigo:input.code.trim(),tipt_id:type.id,atra_id:attr.id,ubicacion:{lote_id:Number(input.lotId),ubic_fecha:input.installedAt,vigi_id:input.vigilanceId,tecn_id:input.technicianId,ubic_long:input.longitude,ubic_lat:input.latitude}});
    return trapFromApi(created);
  },
  async updateTrap(code, input) {
    const found=await http.get<{trampa:ApiTrap|null}>(API.trapByCode(code));
    if(!found.trampa) throw new Error('La trampa no tiene una ubicación vigente.');
    const [attrs,states]=await Promise.all([http.get<ApiItemCatalogo[]>('/catalogos/atrayente'),http.get<ApiItemCatalogo[]>('/catalogos/estado_registro')]);
    const attr=attrs.find(t=>t.descripcion===input.attractant);
    const state=states.find(t=>t.descripcion===(input.status==='Activa'?'activo':input.status==='Inactiva'?'inactivo':'en mantenimiento'));
    if(!attr || !state || !input.technicianId) throw new Error('Selecciona atrayente, estado válido y técnico responsable.');
    return trapFromApi(await http.patch<ApiTrap>(API.trap(String(found.trampa.tram_id)),{atra_id:attr.id,esta_id:state.id,tecn_id_estado:input.technicianId}));
  },
  updateLot: async (id, input) => lotFromApi(await http.patch<ApiLot>(API.lot(id), { lote_area: input.areaHa })),
};

/* ------------------------------------------------------------------ revisiones */
export const httpReviews: ReviewRepository = {
  async list() {
    const rows=await todas<{visi_id:string}>(API.reviews);
    return (await Promise.all(rows.map(v=>http.get<ApiRevision>(API.review(v.visi_id))))).flatMap(revisionFromApi);
  },
  async get(id) {
    const [visit,reading]=id.split('~'); const rows=revisionFromApi(await http.get<ApiRevision>(API.review(visit)));
    const record=reading?rows.find(r=>r.id===id):rows[0];
    if(!record) throw new Error('No se encontró la lectura en esta visita.');
    return record;
  },
  async resolve(id,action) {
    const [visit,reading]=id.split('~');
    if(action.kind==='confirmar') await http.post(API.visitAcceptance(visit));
    else {
      if(!reading) throw new Error('Selecciona una lectura antes de corregir o rechazar.');
      if(action.kind==='corregir') await http.post(API.readingCorrections(reading),{lect_especimenes:action.captures,motivo:action.reason.trim()});
      else await http.post(API.readingCancellations(reading),{motivo:action.reason.trim()});
    }
    return httpReviews.get(id);
  },
};

/* ------------------------------------------------------------------ planeación */
export const httpPlanning: PlanningRepository = {
  list: async () => (await todas<ApiPlanning>(API.plannings)).map(planningFromApi),
  get: async id => planningFromApi(await http.get<ApiPlanning>(API.planning(id))),
  recipients: async kind => (await http.get<{ usua_id: number; nombre: string; subtitulo: string }[]>(API.planningRecipients, { tipo: kind })).map(v => ({ id: String(v.usua_id), name: v.nombre, subtitle: v.subtitulo })),
  async create(input) {
    // PENDIENTE (al implementar planificación en el backend): el documento se sube primero por
    // POST /archivos (URL firmada) y se envía su `arch_id` como `arch_id_documento`.
    const { document } = input;
    if (document) throw new ApiError('La subida del documento de instrucciones aún no está disponible.', 501);
    return planningFromApi(await http.post<ApiPlanning>(API.plannings, planningRequest(input)));
  },
  respond: async (id, decision, reason) => planningFromApi(decision === 'Aceptada'
    ? await http.post<ApiPlanning>(API.planningAccept(id), { observacion: reason?.trim() || undefined })
    : await http.post<ApiPlanning>(API.planningReject(id), { motivo: reason?.trim() ?? '' })),
};

/* ------------------------------------------------------------------ productor */
export const httpProducer: ProducerRepository = {
  async cropLots() {
    // El resumen por lote funciona sin decidir el indicador agregado lotes_revisados.
    const lots=await httpLots.list();
    return Promise.all(lots.map(async lot=>{
      const s=await http.get<ApiSummary>(API.lotControl(lot.id));
      return {lot:{...lot,lastVisit:s.ultima_visita,scenario:s.escenario ?? lot.scenario},mtd:s.mtd==null?null:Number(s.mtd),
        trapRange:lot.trapCodes.filter(Boolean).join(' a ') || `${lot.trapsTotal} trampas`,lastVisit:s.ultima_visita?.slice(0,10) ?? 'Sin visitas',
        lastApplication:s.ultima_aplicacion?.slice(0,10) ?? 'Sin registro',expectedHarvest:s.cosecha_esperada ?? 'Sin registro'};
    }));
  },
  async lotStatus(id) { const [s,l]=await Promise.all([http.get<ApiSummary>(API.lotControl(id)),httpLots.get(id)]); return statusFromApi(s,l); },
  applications: async () => (await todas<ApiApplication>(API.producer.applications)).filter(a=>!a.anulada).map(applicationFromApi),
  async registerApplication(a) {
    if (!a.registrationId || !a.doseUnitId || !a.areaUnitId || !(a.doseValue!>0)) throw new Error('Completa la dosis y las unidades de catálogo.');
    return applicationFromApi(await http.post<ApiApplication>(API.producer.applications, {
      apli_registro_id:a.registrationId,lote_id:Number(a.lotId),apli_producto_texto:a.product,
      apli_dosis:a.doseValue,apli_dosis_uni_id:a.doseUnitId,apli_area_tratada:a.areaHa,apli_area_uni_id:a.areaUnitId,
      apli_responsable_nombre:a.responsible,apli_observaciones:a.note ?? null,t_observacion:observationAt(a.at.slice(0,10))
    }));
  },
  harvests: async () => (await todas<ApiHarvest>(API.producer.harvests)).filter(h=>!h.anulada).map(harvestFromApi),
  async saveHarvest(h) {
    if (!h.expectedDate || h.expectedKg==null || !h.unitId) throw new Error('Indica la cosecha esperada y su unidad.');
    const values={cose_fecha_esperada:h.expectedDate,cose_volumen_esperado:h.expectedKg,cose_fecha_real:h.actualDate ?? null,cose_volumen_real:h.actualKg ?? null,cose_volumen_uni_id:h.unitId};
    if(h.recordId) return harvestFromApi(await http.post<ApiHarvest>(API.producer.harvestVersions(h.recordId),{accion:'corregir',version_esperada:h.version,cambios:values,motivo:'Actualización de cosecha por el productor'}));
    return harvestFromApi(await http.post<ApiHarvest>(API.producer.harvests,{...values,cose_registro_id:h.registrationId,lote_id:Number(h.lotId),t_observacion:h.capturedAt ?? new Date().toISOString()}));
  },
  history: async () => (await todas<ApiActivity>(API.producer.history)).map(r=>({id:r.registro_id,at:r.t_observacion,lotId:String(r.lote_id),what:[r.titulo,r.detalle].filter(Boolean).join(' · '),by:r.autor,
    kind:r.tipo==='aplicacion'?'Aplicaciones':r.tipo==='cosecha'?'Cosecha':'Visitas del técnico',origin:r.linaje==='autorreporte'?'Autoreporte':'Inspección oficial'} as ProducerHistoryRow)),
  timeline: async () => (await todas<ApiActivity>(API.producer.history)).map(r=>({at:r.t_observacion,title:r.titulo,subtitle:r.detalle ?? '',badge:r.linaje==='autorreporte'?'Autoreporte':'Inspección oficial'})),
};

/* ------------------------------------------------------------------ administración: usuarios */
type ApiRol = ApiUsuarioSesion['rol'];
/** `UsuarioAdmin` del backend (vista sigat.v_usuario_admin). */
interface ApiUsuarioAdmin {
  usua_id: number; pers_cc: number; nombre: string; apellido: string; nombre_completo: string; iniciales: string;
  correo: string | null; telefono: string | null; direccion: string | null; usuario: string;
  rol: ApiRol; rol_descripcion: string; acceso: 'solo_movil' | 'web_y_movil'; activo: boolean; proveedor: 'local' | 'externo';
  ultimo_acceso: string | null; requiere_cambio_contrasena: boolean; cent_id?: number | null; muni_id?: number | null; predios?: number;
}
const ROL_A_PANTALLA: Record<ApiRol, UserRole> = {
  ADMINISTRADOR: 'Administrador', AGRONOMO_SUPERVISOR: 'Agrónomo', TECNICO: 'Técnico', PRODUCTOR: 'Productor',
};
const PANTALLA_A_ROL: Record<UserRole, ApiRol> = {
  Administrador: 'ADMINISTRADOR', 'Agrónomo': 'AGRONOMO_SUPERVISOR', 'Técnico': 'TECNICO', Productor: 'PRODUCTOR',
};

export function toAppUser(u: ApiUsuarioAdmin): AppUser {
  const role = ROL_A_PANTALLA[u.rol];
  return {
    id: String(u.usua_id), cedula: String(u.pers_cc), firstName: u.nombre, lastName: u.apellido, name: u.nombre_completo,
    initials: u.iniciales, email: u.correo ?? '', phone: u.telefono ?? undefined, address: u.direccion ?? undefined,
    username: u.usuario, role, active: u.activo,
    access: u.acceso === 'solo_movil' ? 'Solo móvil' : role === 'Administrador' ? 'Web' : 'Móvil y web',
    note: u.proveedor === 'externo' ? 'Cuenta institucional' : u.requiere_cambio_contrasena ? 'Debe cambiar la contraseña' : undefined,
    mustChangePassword: u.requiere_cambio_contrasena, lastAccess: u.ultimo_acceso,
    centerId: u.cent_id != null ? String(u.cent_id) : undefined, municipalityId: u.muni_id != null ? String(u.muni_id) : undefined,
  };
}

const vacioANull = (v?: string) => (v?.trim() ? v.trim() : null);
const idONull = (v?: string) => (v ? Number(v) : null);

/** `NuevoUsuario`. Técnico y administrador llevan centro de acopio; productor, municipio. */
export function toNuevoUsuario(i: NewUserInput) {
  const rol = PANTALLA_A_ROL[i.role];
  return {
    pers_cc: Number(i.cedula), nombre: i.firstName.trim(), apellido: i.lastName.trim(), correo: vacioANull(i.email),
    telefono: vacioANull(i.phone), direccion: vacioANull(i.address), usuario: i.username.trim(), rol,
    contrasena_temporal: i.password ? i.password : null,
    datos_rol: { cent_id: rol === 'TECNICO' || rol === 'ADMINISTRADOR' ? idONull(i.centerId) : null, muni_id: rol === 'PRODUCTOR' ? idONull(i.municipalityId) : null },
  };
}

/** `ActualizacionUsuario` (PATCH): solo los campos que cambiaron. Un campo vaciado viaja como null. */
export function toActualizacionUsuario(i: UpdateUserInput) {
  const c: Record<string, unknown> = {};
  if (i.cedula !== undefined) c.pers_cc = Number(i.cedula);
  if (i.firstName !== undefined) c.nombre = i.firstName.trim();
  if (i.lastName !== undefined) c.apellido = i.lastName.trim();
  if (i.email !== undefined) c.correo = vacioANull(i.email);
  if (i.phone !== undefined) c.telefono = vacioANull(i.phone);
  if (i.address !== undefined) c.direccion = vacioANull(i.address);
  if (i.username !== undefined) c.usuario = i.username.trim();
  if (i.role !== undefined) c.rol = PANTALLA_A_ROL[i.role];
  if (i.role !== undefined || i.centerId !== undefined || i.municipalityId !== undefined) {
    c.datos_rol = { cent_id: idONull(i.centerId), muni_id: idONull(i.municipalityId) };
  }
  return c;
}

interface ApiItemCatalogo { id: number; descripcion: string; codigo?: string | number | null; activo?: boolean; atributos?: Record<string, unknown> }
interface ApiMunicipio { muni_id: number; muni_descripcion: string; muni_codigo: string | null; divipola?: string | null; depa_id: number }

export const httpAdmin: AdminRepository = {
  async overview() {
    const o=await http.get<{usuarios_activos:number;roles:number;trampas:number;predios:number;sistema:{etiqueta:string;valor:string;tono:'ok'|'warn'}[];recientes:{resumen:string;bita_t_registro:string}[];pendientes:{titulo:string;nota:string;destacado:boolean}[]}>(API.admin.overview);
    return {activeUsers:o.usuarios_activos,roles:o.roles,traps:o.trampas,farms:o.predios,system:o.sistema.map(s=>({label:s.etiqueta,value:s.valor,tone:s.tono})),recent:o.recientes.map(s=>({text:s.resumen,meta:s.bita_t_registro})),pending:o.pendientes.map(s=>({title:s.titulo,note:s.nota,highlight:s.destacado}))};
  },
  users: async () => (await todas<ApiUsuarioAdmin>(API.users)).map(toAppUser),
  user: async id => toAppUser(await http.get<ApiUsuarioAdmin>(API.user(id))),
  async userFormOptions() {
    const [centros, municipios] = await Promise.all([
      http.get<ApiItemCatalogo[]>(API.centers), http.get<ApiMunicipio[]>(API.municipalities),
    ]);
    return {
      centers: centros.filter(c => c.activo !== false).map((c): Option => ({ id: String(c.id), label: c.descripcion })),
      municipalities: municipios.map((m): Option => ({ id: String(m.muni_id), label: m.divipola ? `${m.muni_descripcion} (${m.divipola})` : m.muni_descripcion })),
    };
  },
  createUser: async i => toAppUser(await http.post<ApiUsuarioAdmin>(API.users, toNuevoUsuario(i))),
  updateUser: async (id, i) => toAppUser(await http.patch<ApiUsuarioAdmin>(API.user(id), toActualizacionUsuario(i))),
  async deletePreview(id) {
    const r = await http.get<{ tiene_actividad: boolean; resultado_esperado: DeletePreview['outcome']; explicacion: string }>(API.userDeletion(id));
    return { hasActivity: r.tiene_actividad, outcome: r.resultado_esperado, explanation: r.explicacion };
  },
  async deleteUser(id, reason) {
    const r = await http.post<{ resultado: DeleteResult['outcome']; mensaje: string }>(API.userDeletion(id), { motivo: reason.trim() });
    return { outcome: r.resultado, message: r.mensaje };
  },
  setUserActive: async (id, active) => toAppUser(await http.post<ApiUsuarioAdmin>(API.userStatus(id), { activo: active })),
  assignPassword: async (id, newPassword) => {
    await http.post(API.userPasswordReset(id), { nueva_contrasena: newPassword, exigir_cambio: true });
  },
  audit: async () => (await todas<{bita_t_registro:string;usuario:string|null;resumen:string;bita_tabla:string;categoria:AuditEntry['type']}>(API.admin.audit)).map(a=>({at:a.bita_t_registro,user:a.usuario ?? 'Sistema',action:a.resumen,entity:a.bita_tabla,type:a.categoria})),
  farms: () => geographyRepository.farms(),
  updateFarm: f => geographyRepository.updateFarm(f),
};

/* ------------------------------------------------------------------ programa y catálogos */
export const httpProgram: ProgramRepository = {
  get: async () => {const farm=await currentFarm();return programFromApi(await http.get<ApiProgram>(API.program(farm.id)),farm.name);},
  saveNewVersion: async (p,since) => {const farm=await currentFarm();return programFromApi(await http.post<ApiProgram>(API.programVersions(farm.id),programRequest(p,since)),farm.name);},
  async catalogs() {
    const r = await http.get<{ codigo: string; titulo: string; editable: boolean; total_items: number; resumen: string }[]>(API.catalogs);
    return r.map((c): CatalogCard => ({
      id: c.codigo, title: c.titulo, summary: c.resumen, detail: `${c.total_items} elementos`,
      mode: c.editable ? 'Editable' : 'Solo lectura', action: c.editable ? 'Editar' : 'Ver',
    }));
  },
  catalogItems: async id => (await http.get<ApiItemCatalogo[]>(API.catalogItems(id), { incluir_inactivos: true })).map((x): CatalogItem => ({ id: x.id, descripcion: x.descripcion, codigo: x.codigo, activo: x.activo ?? true, atributos: x.atributos ?? {} })),
  saveCatalogItems: async (id, items) => {
    const r=await http.put<{codigo:string;titulo:string;editable:boolean;total_items:number;resumen:string}>(API.catalogItems(id), { items: items.map(x => ({...x, descripcion:x.descripcion.trim()})) });
    return {id:r.codigo,title:r.titulo,summary:r.resumen,detail:`${r.total_items} elementos`,mode:r.editable?'Editable':'Solo lectura',action:r.editable?'Editar':'Ver'};
  },
};

/* ------------------------------------------------------------------ notificaciones */
/** `Notificacion` del backend. `destino` = pantalla que abre el aviso (y el id del registro, si aplica). */
interface ApiNotificacion {
  noti_id: number; categoria: string; titulo: string; cuerpo: string; creada_en: string; leida_en: string | null; leida: boolean;
  destino: { ruta: string; argumento: string | null } | null;
}
export const toAppNotification = (n: ApiNotificacion): AppNotification => ({
  id: String(n.noti_id), title: n.titulo, body: n.cuerpo, at: n.creada_en, read: n.leida,
  to: n.destino ? (n.destino.argumento ? `${n.destino.ruta}?id=${encodeURIComponent(n.destino.argumento)}` : n.destino.ruta) : undefined,
});

export const httpNotifications: NotificationRepository = {
  // Los 50 más recientes (primera página): es lo que cabe en el panel de la campana.
  list: async () => ((await http.get<ApiPagina<ApiNotificacion>>(API.notifications))?.items ?? []).map(toAppNotification),
  markRead: async id => { await http.post(API.notificationRead(id)); },
  markAllRead: async () => { await http.post(API.notificationsRead); },
};
