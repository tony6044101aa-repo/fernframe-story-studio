import { useRef } from "react";
import { Download, FlaskConical, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { createDemoStory, projectToStory, STYLES, storySchema, type StoryDocument, type StoryLanguage, type StoryStyle } from "@/lib/story";
import type { DocumentaryProject } from "@/lib/documentary-types";

interface Props { project: DocumentaryProject; onChange: (patch: { style?: StoryStyle; language?: StoryLanguage }) => void; onImport: (story: StoryDocument) => void; }
export function StoryControls({ project, onChange, onImport }: Props) {
  const input = useRef<HTMLInputElement>(null);
  async function importFile(file: File) {
    if (file.size > 2 * 1024 * 1024) { toast.error("A história deve ter no máximo 2 MB."); return; }
    try { const story = storySchema.parse(JSON.parse(await file.text())); onImport(story); toast.success("História importada."); } catch { toast.error("Este arquivo não contém uma história válida."); }
  }
  return <div className="w-full space-y-4 border-y border-border py-4">
    <div className="flex flex-wrap items-end justify-center gap-4">
      <fieldset className="min-w-0"><legend className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Estilo do projeto</legend><div className="flex flex-wrap gap-2">{STYLES.map(style => <Button key={style.id} variant={project.style === style.id ? "default" : "outline"} aria-pressed={project.style === style.id} onClick={() => onChange({ style: style.id })} className="h-10 gap-2"><span>{style.label}</span><span className="text-xs opacity-75">{style.format}</span></Button>)}</div></fieldset>
      <label className="text-xs font-semibold uppercase text-muted-foreground">Idioma<select aria-label="Idioma do projeto" value={project.language} onChange={e => onChange({ language: e.target.value as StoryLanguage })} className="mt-2 block h-10 rounded-md border border-input bg-background px-3 text-sm normal-case text-foreground"><option value="pt-BR">Português</option><option value="en">English</option><option value="es">Español</option></select></label>
    </div>
    <div className="flex flex-wrap justify-center gap-2">
      <input ref={input} className="hidden" type="file" accept=".json,application/json" aria-label="Importar história" onChange={e => { const file = e.target.files?.[0]; if (file) void importFile(file); e.target.value = ""; }} />
      <Button variant="ghost" className="gap-2 text-xs" onClick={() => input.current?.click()}><Upload className="size-3.5" />Importar história</Button>
      <Button variant="ghost" className="gap-2 text-xs" onClick={() => { const url = URL.createObjectURL(new Blob([JSON.stringify(projectToStory(project), null, 2)], { type: "application/json" })); const a = document.createElement("a"); a.href = url; a.download = "story.json"; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }}><Download className="size-3.5" />Baixar história</Button>
      <Button variant="ghost" className="gap-2 text-xs" onClick={() => { if (project.voiceoverScript.trim() && !window.confirm("Substituir o projeto atual pela demonstração?")) return; onImport({ ...createDemoStory(), style: project.style, language: "pt-BR" }); }}><FlaskConical className="size-3.5" />Abrir demonstração</Button>
    </div>
  </div>;
}