import { useEffect,useState } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { useAuth } from './auth';
import { http } from '@/data/http/client';
import { Select } from '@/core/ui';
import { selectFarm,selectedFarmId } from '@/data/farmSelection';

export function FarmPicker() {
  const [selected,setSelected]=useState(selectedFarmId);
  const {user}=useAuth(); const qc=useQueryClient();
  const q=useQuery({queryKey:['available-farms',user?.id],queryFn:()=>http.get<{pred_id:number;pred_nombre:string}[]>('/yo/predios'),enabled:!!user});
  useEffect(()=>{const update=()=>setSelected(selectedFarmId());window.addEventListener('sigat:farm',update);return ()=>window.removeEventListener('sigat:farm',update);},[]);
  const rows=q.data ?? []; const current=rows.find(f=>String(f.pred_id)===selected) ?? rows[0];
  return <Select aria-label="Finca de trabajo" value={String(current?.pred_id ?? '')} onChange={async e=>{setSelected(e.target.value);selectFarm(e.target.value);await qc.invalidateQueries();}}>
    {!rows.length && <option value="">Sin fincas disponibles</option>}{rows.map(f=><option key={f.pred_id} value={f.pred_id}>{f.pred_nombre}</option>)}
  </Select>;
}
