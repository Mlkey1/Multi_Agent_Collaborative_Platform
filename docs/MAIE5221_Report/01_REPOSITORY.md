# 1. Complete codebase and commit verification

**MAIE5221 / ARIN5202 (L1) · Evolutionary Multi-Agent Collaboration System · 18 December 2026**

**GitHub repository** — <https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform>

**Implementation for review** — [main branch](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/main) · [pinned source tree](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/d6f89fcecc4e282246b95a0665c8ba0f3ba66d07) · [Web commit history](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commits/Web/)

The default `main` branch includes the TypeScript application, evaluation harness and published run records from `Web` through `d6f89fcecc4e282246b95a0665c8ba0f3ba66d07`. The [develop branch](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/tree/develop) preserves the earlier scenario runner. The two screenshots capture the branch layout before integration, when `main` still pointed to `4e3283f`.

## 1.1 Development record

At capture time, the five remote branch heads contained **34 distinct commits** dated 4 November through 14 December 2026. The table uses the author strings stored in Git. The third column counts commits touching `src/`, `test/` or `web/` across all five heads, including work on feature branches. A commit touching several paths counts once. Scope and diffs provide the substantive evidence behind these counts.

| Git author | Author dates in 2026 | Code or test commits / all | Examples of work |
|---|---|---:|---|
| Mikey | Nov 4–23 | 4 / 7 | [Workspace and model workflows](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/25d5911), [delegation and evaluation](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/0ea60a4), [six-run export](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/f8aebd0) |
| beifang | Nov 15–17 | 11 / 13 | [Collaboration runtime](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/e58a2cc), [tools and isolation](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/8a54daa), [reviewed memory and metrics](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/62b2da2), [scenario runner](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/1db14ec) |
| CHEN Ziyang | Nov 17–Dec 14 | 9 / 9 | [Experience retrieval](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/bd8f42a), [Web learning](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/ad1c13d), [test evidence and rework](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/e8c790c), [replacement accounting](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/d6f89fc) |
| diego-pang | Nov 19–24 | 2 / 4 | [Approved GitHub push](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/b470efb) on the feature branch and [latency controls](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/b5951f5) on Web |
| diego | Nov 25 | 1 / 1 | [Team source-file access and search changes](https://github.com/Mlkey1/Multi_Agent_Collaborative_Platform/commit/9bfbdfe) |

The two histories share implementation content. For example, `src/collaboration/message-bus.ts` and `src/collaboration/scheduler.ts` have identical Git blob IDs on `develop` and `Web`. Git records the earlier work on `develop` separately from its appearance on `Web`. The graph does not show a merge between these roots.

## 1.2 Commit-history screenshots

**Figure 1. Integrated application and Git push work.** The graph includes the default branch, the November evaluation exports and the December revisions to verification, recovery and metrics.

![Git history for Web, main and feature/git-push with hashes, dates, authors and subjects](figures/web-history.png)

**Figure 2. Runtime and memory development.** The second graph follows the runtime from the design baseline through isolation, providers and the Mid-Test harness into the memory feature branch.

![Git history for develop and feature/memory-loop with hashes, dates, authors and subjects](figures/runtime-history.png)

These browser screenshots show the unedited UTF-8 output from Git in a bare clone made before integration. Each row gives the short object ID, author date, author and original subject. The captures retain the original languages and branch labels. The following read-only commands reproduce the two views in that clone.

```sh
git log --graph --decorate=short --date-order --date=short --format='%h %ad %<(12)%an %s%d' Web feature/git-push
git log --graph --decorate=short --date-order --date=short --format='%h %ad %<(12)%an %s%d' develop feature/memory-loop
git shortlog -sn --all
git shortlog -sn --all -- src test web
```

**Scope of attribution.** The history shows work by multiple authors over several weeks. Git author names alone cannot establish the course roster or whether `diego` and `diego-pang` identify one person. Some contributions are concentrated in a few days. These records establish the dates and code changes shown, but cannot establish sustained participation by every enrolled member throughout the half-semester.
