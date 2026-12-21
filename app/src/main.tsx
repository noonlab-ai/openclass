import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Route, Routes, useParams } from "react-router"

import "./index.css"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Home } from "@/pages/Home"
import { CoursePage } from "@/pages/Course"
import { LessonPage } from "@/pages/Lesson"

/** A fresh lesson page per lesson: its position, chapters and questions never carry over from the last one. */
function LessonRoute() {
  const { slug, lesson } = useParams()
  return <LessonPage key={`${slug}/${lesson}`} />
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider defaultTheme="system">
      <TooltipProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/c/:slug" element={<CoursePage />} />
            <Route path="/c/:slug/:lesson" element={<LessonRoute />} />
          </Routes>
        </BrowserRouter>
        <Toaster />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>
)
