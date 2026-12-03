import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { geographyRepository } from '@/data/geographyRepository';
import { ErrorBox } from '@/core/ui';
import { GeographicMap } from './GeographicMap';
import './geography.css';

export function LotTrapMap({farmId,lotId}:{farmId:string;lotId:string}) {
  const [selected,setSelected]=useState<string|null>(null);
  const [notice,setNotice]=useState('');
  const [background,setBackground]=useState<'online'|'local'>('online');
  const q=useQuery({queryKey:['geography',farmId],queryFn:()=>geographyRepository.map(farmId),enabled:!!farmId});
  if(q.error) return <ErrorBox error={q.error}/>;
  if(!q.data) return <p>Cargando mapa…</p>;
  const collection={...q.data,features:q.data.features.filter(f=>(f.properties.kind==='lote' && String(f.properties.serverId)===lotId)||f.properties.lotId===`lote:${lotId}`)};
  if(!collection.features.length) return <p>Este lote todavía no tiene geometría registrada.</p>;
  return <><section className="geo-map-section" style={{height:420}}><GeographicMap collection={collection} selectedId={selected} drawing={null} editVertices={false} hidden={[]} background={background} gpsPoints={[]}
    onSelect={setSelected} onCreate={()=>{}} onGeometry={()=>{}} onError={message=>{setNotice(message);setBackground('local');}} onCoordinate={()=>{}}/></section>{notice && <p>{notice}</p>}
    {selected && <p>{collection.features.find(f=>f.id===selected)?.properties.name}</p>}</>;
}
