import { Download, FolderPlus, Plus, Upload } from "lucide-react";
import DepartmentHeader, { type HeaderAgent } from "@/components/layout/department/DepartmentHeader";

export interface LibraryActionsProps { onAddLead: () => void; onImport: () => void; onExport: () => void; onCreateList: () => void }

export function LibraryActions({ onAddLead, onImport, onExport, onCreateList }: LibraryActionsProps) {
  return (
    <>
      <button type="button" className="ag-btn ag-btn-secondary" data-icon onClick={onImport} title="Import CSV" aria-label="Import CSV"><Upload aria-hidden /></button>
      <button type="button" className="ag-btn ag-btn-secondary" data-icon onClick={onExport} title="Export CSV" aria-label="Export CSV"><Download aria-hidden /></button>
      <button type="button" className="ag-btn ag-btn-secondary" onClick={onAddLead}><Plus aria-hidden /> Add lead</button>
      <button type="button" className="ag-btn ag-btn-primary" onClick={onCreateList}><FolderPlus aria-hidden /> Create list</button>
    </>
  );
}

export function LibraryHeader({ agent, ...actions }: LibraryActionsProps & { agent: HeaderAgent }) {
  return <DepartmentHeader title="Lead Library" description="Every company found for you, and what to do next." agent={agent} actions={<LibraryActions {...actions} />} />;
}
