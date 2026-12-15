// PostCSS runs Tailwind CSS 4 over the storefront stylesheet
// (src/app/(frontend)/styles.css). The admin panel has its own styles.
const config = {
  plugins: {
    '@tailwindcss/postcss': {},
  },
}

export default config
