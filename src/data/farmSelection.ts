let owner='';
export function farmSelectionOwner(id:string) {owner=id;}
export function selectedFarmId():string|null {try{return localStorage.getItem(`sigat.farm.${owner}`);}catch{return null;}}
export function selectFarm(id:string) {try{localStorage.setItem(`sigat.farm.${owner}`,id); window.dispatchEvent(new Event('sigat:farm'));}catch{/* La consulta seguirá disponible. */}}
