import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // 相对 base：GitHub Pages 项目页（/仓库名/）与 Vercel 根路径都能直接工作
  base: './',
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
})
