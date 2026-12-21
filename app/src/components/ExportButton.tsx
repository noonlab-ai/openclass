import { useState } from "react"
import { DownloadIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { exportCourse } from "@/lib/api"

const lessons = (n: number) => `${n} ${n === 1 ? "lesson" : "lessons"}`

/** Save the course's finished lessons as one .oclass file. */
export function ExportButton({ slug }: { slug: string }) {
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const r = await exportCourse(slug)
      const a = document.createElement("a")
      a.href = r.url
      a.download = `${slug}.oclass`
      a.click()
      toast.success(`Exported ${lessons(r.lessons.length)}`, r.skipped.length ? {
        description: `Left out, not finished: ${r.skipped.map((s) => s.id).join(", ")}. Run openclass export ${slug} to see why.`,
        duration: 12_000,
      } : undefined)
    } catch (e) {
      toast.error("Could not export this course", { description: <span className="whitespace-pre-line">{(e as Error).message}</span>, duration: 12_000 })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button variant="outline" size="sm" onClick={save} disabled={busy}>
      {busy ? <Spinner /> : <DownloadIcon />}
      {busy ? "Exporting…" : "Export"}
    </Button>
  )
}
