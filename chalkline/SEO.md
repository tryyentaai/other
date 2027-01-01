# Chalkline SEO checklist

Indexing is **off on purpose** (`noindex,nofollow`) while Chalkline is a private concept. Everything below is built so that turning it on is one change plus the launch items.

## Built in (2027-01-01)
| Area | What's in place |
|---|---|
| Titles | Unique title per page, set on every route change (`META` in app.js). Pattern: `Service + City | Chalkline` |
| Descriptions | Unique meta description per page, 120 to 160 characters, with the service and the neighborhood |
| Canonical | `<link rel="canonical">` updated per page |
| Social | Open Graph and Twitter tags, a 1200×630 preview image, title and URL updated per page |
| Structured data | `MedicalBusiness` + `HealthAndBeautyBusiness` JSON-LD: name, address, geo, phone, hours, price range, founder, Botox and Dysport unit prices. `FAQPage` JSON-LD built from the same source as the on-page FAQ, so they never drift apart |
| Headings | One `h1` per page; `h2` for sections; `h3` for items |
| Local signals | Name, address and phone match everywhere; "RiNo" and "Denver" appear in the hero, titles and descriptions; area served is listed |
| Images | Descriptive alt text (with the AI-generated note); width and height set to prevent layout shift; lazy loading below the fold; the hero photo is preloaded with high priority |
| Fonts | Self-hosted, subset, `font-display: swap`, display font preloaded |
| Copy | Written in plain language that matches how people search ("Botox prices by area", "filler dissolving"), with no keyword stuffing |
| Accessibility | Skip link, labelled controls, visible focus, reduced-motion support, contrast checked. This overlaps with SEO quality signals |

## Launch blockers (do these before switching indexing on)
1. **Real URLs for each page.** Pages currently live behind `#team`, `#menu` and similar hash links, and Google treats everything after `#` as the same page. Generate a static `index.html` for each route (`/team/`, `/services/`, `/pricing/`…) with the content pre-rendered, and switch the in-app links to real paths.
2. **Own domain.** `robots.txt` and `sitemap.xml` only work at a domain root. On `github.io/other/…` we can't control them. Move to a real domain, then add both files.
3. **Load the 3D engine only on the pricing page.** three.js loads on every page today, which slows the first paint on phones. Load it when someone opens Pricing by area.
4. **Google Business Profile** with the same name, address, phone and hours, plus real photos.
5. **Replace sample content.** Reviews, before-and-afters and the team must be real, with consent, before launch.
6. **Flip the switch.** Change the robots meta to `index,follow` and submit the sitemap in Search Console.
