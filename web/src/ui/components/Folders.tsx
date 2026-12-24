import { useState } from 'react';
import { useEngine } from '../useEngine';
import type { Folder } from '../../core/types';
import { randomId } from '../../lib/b64';
import { Modal } from './Modal';
import { IcEdit, IcPlus } from './icons';
import { toastError } from '../toast';

/** Sohbet klasörleri: listeleme, oluşturma, düzenleme */
export function FolderDialog({ onClose }: { onClose: () => void }) {
  const e = useEngine();
  const folders = e.settings.folders;
  const [ed, setEd] = useState<Folder | null>(folders.length ? null : { id: randomId(), name: '', convs: [] });
  const save = (l: Folder[]) => e.setFolders(l).catch(toastError);
  const convs = [...e.convs.values()].filter((c) => !c.request && !c.locked).sort((a, b) => b.lastTs - a.lastTs);
  if (!ed) return (
    <Modal title="Klasörler" onClose={onClose}>
      <div className="-mx-5">
        {folders.map((f) => <button key={f.id} className="row-btn" onClick={() => setEd(f)}><span className="min-w-0 flex-1"><span className="block truncate text-[15.5px]">{f.name}</span><span className="text-[13px] text-faint">{f.convs.filter((c) => e.convs.has(c)).length} sohbet</span></span><IcEdit size={17} className="text-muted" /></button>)}
        {folders.length < 10 && <button className="row-btn text-accent" onClick={() => setEd({ id: randomId(), name: '', convs: [] })}><IcPlus size={20} /> Yeni klasör</button>}
      </div>
    </Modal>
  );
  const exists = folders.some((f) => f.id === ed.id);
  return (
    <Modal title={exists ? 'Klasörü düzenle' : 'Yeni klasör'} onClose={onClose}>
      <label className="label" htmlFor="fd-n">Klasör adı</label>
      <input id="fd-n" className="input" maxLength={24} placeholder="Örn. İş, Aile" value={ed.name} onChange={(x) => setEd({ ...ed, name: x.target.value })} />
      <p className="label mt-4">Sohbetler</p>
      <div className="-mx-5 max-h-[40dvh] overflow-y-auto">
        {convs.map((c) => <label key={c.id} className="row-btn cursor-pointer py-2.5"><input type="checkbox" className="h-[18px] w-[18px] accent-[#22C55E]" checked={ed.convs.includes(c.id)} onChange={(x) => setEd({ ...ed, convs: x.target.checked ? [...ed.convs, c.id] : ed.convs.filter((y) => y !== c.id) })} /><span className="truncate text-[15px]">{e.titleOf(c)}</span></label>)}
      </div>
      <div className="mt-4 flex gap-2">
        {exists && <button className="btn-danger" onClick={() => { void save(folders.filter((f) => f.id !== ed.id)); onClose(); }}>Sil</button>}
        <button className="btn-primary flex-1" disabled={!ed.name.trim()} onClick={() => { const n = { ...ed, name: ed.name.trim() }; void save(exists ? folders.map((f) => (f.id === n.id ? n : f)) : [...folders, n]); onClose(); }}>Kaydet</button>
      </div>
    </Modal>
  );
}
