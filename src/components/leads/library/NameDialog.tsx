// A small, named prompt (create a list, save a view, tag). Replaces the browser's own prompt box.
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface NameAsk { title: string; description: string; label: string; button: string; suggestions?: string[]; onDone: (name: string) => void }

export function NameDialog({ ask, onClose }: { ask: NameAsk | null; onClose: () => void }) {
  const [name, setName] = useState("");
  useEffect(() => { setName(""); }, [ask]);
  return (
    <Dialog open={!!ask} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>{ask?.title}</DialogTitle><DialogDescription>{ask?.description}</DialogDescription></DialogHeader>
        <form className="lib-dialog" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { ask?.onDone(name.trim()); onClose(); } }}>
          <label>{ask?.label}<input autoFocus className="rd-input" value={name} onChange={(e) => setName(e.target.value)} list="lib-names" maxLength={80} /></label>
          <datalist id="lib-names">{ask?.suggestions?.map((s) => <option key={s} value={s} />)}</datalist>
          <div className="lib-dialog__foot"><button type="button" className="ag-btn ag-btn-ghost" onClick={onClose}>Cancel</button><button type="submit" className="ag-btn ag-btn-primary" disabled={!name.trim()}>{ask?.button}</button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
