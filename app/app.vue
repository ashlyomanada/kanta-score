<template>
  <div class="app-shell">
    <header class="topbar">
      <NuxtLink to="/" class="brand" aria-label="KantaScore Home">
        <span class="brand-mark" aria-hidden="true">♪</span>
        <span>KantaScore</span>
      </NuxtLink>

      <nav class="nav-links" aria-label="Main navigation">
        <NuxtLink to="/" class="nav-link">Home</NuxtLink>
        <NuxtLink to="/history" class="nav-link">History</NuxtLink>
      </nav>
    </header>

    <main class="page-main">
      <NuxtPage />
    </main>

    <footer class="site-footer">
      Mic audio is processed strictly in your browser — never recorded or uploaded. Free Sing mode scores pitch steadiness without comparing against the original song melody.
    </footer>
  </div>
</template>
