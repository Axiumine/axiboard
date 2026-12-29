/* SPDX-License-Identifier: GPL-3.0-only */
/* Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni */
/* Included first in the C files of the native modules of the Linux app and of Axiboard
   Server (CFLAGS in .github/workflows/release.yml). glibc 2.38 has a new version of fmod, which only leaves out an old
   error hook; SQLite calls it, so a module compiled on Ubuntu 24.04 (glibc 2.39) would not load on
   an older distribution. This names the version every x64 glibc has, and every arm64 one. */
#if defined(__linux__) && defined(__x86_64__)
__asm__(".symver fmod,fmod@GLIBC_2.2.5");
#elif defined(__linux__) && defined(__aarch64__)
__asm__(".symver fmod,fmod@GLIBC_2.17");
#endif
