# Documentation migration occurrence audit

Historical classification of the original Markdown at `6223287`. Line numbers refer to the original files. A multiplier follows a line when it contains more than one match in the same category. Generic financial uses of **gate** were excluded. The search included venue names, lineage terms, retired flags and ports, and deployment or trial identifiers.

| Original path | Current | Historical | Obsolete | Migration or rollback |
| --- | ---: | ---: | ---: | ---: |
| `AGENTS.md` | 0 | 0 | 0 | 4 |
| `README.md` | 1 | 0 | 0 | 3 |
| `docs/architecture.md` | 0 | 70 | 7 | 0 |
| `docs/CENTRAL_APPLICATION_RUNBOOK.md` | 1 | 0 | 6 | 0 |
| `docs/CURRENT_HANDOFF.md` | 0 | 64 | 7 | 0 |
| `docs/DEVELOPMENT_LOG.md` | 0 | 180 | 0 | 0 |
| `docs/DEVELOPMENT_ROADMAP.md` | 0 | 45 | 0 | 0 |
| `docs/FEATURE_REGISTRY.md` | 0 | 62 | 0 | 0 |
| `docs/LEGACY_ARBITRAGE_REFERENCE.md` | 0 | 77 | 0 | 4 |
| `docs/OPS_02_PUBLIC_SOAK.md` | 0 | 0 | 31 | 0 |
| `docs/PAPER_03_OPERATOR_RUN.md` | 0 | 0 | 50 | 0 |
| `docs/PRODUCTION_RELEASE_RUNBOOK.md` | 1 | 0 | 0 | 0 |
| `docs/PROJECT_MASTER.md` | 0 | 0 | 0 | 5 |
| `docs/RESEARCH_WORKSPACE.md` | 1 | 0 | 0 | 0 |
| `docs/REUSABLE_COMPONENTS.md` | 0 | 0 | 6 | 0 |
| `docs/SAFETY_INVARIANTS.md` | 0 | 13 | 0 | 0 |
| `docs/SPOT_FEE_CONFIGURATION.md` | 0 | 8 | 7 | 2 |
| `docs/TESTING_AND_ACCEPTANCE.md` | 0 | 500 | 0 | 0 |
| `docs/paper-execution-reliability.md` | 0 | 1 | 0 | 0 |
| `docs/safety-and-scope.md` | 0 | 0 | 1 | 0 |
| `docs/system-reliability-audit.md` | 0 | 8 | 0 | 0 |
| **Total** | 4 | 1028 | 115 | 18 |

## Verification of the active tree

The original 25 Markdown documents contained 1,165 matches. The 17 active Markdown documents retain 12 matches on nine lines. They identify the canonical bundle helper or the exact command and artifact paths used in Binance-only acceptance. There are zero active matches for retired venue names, venue flags, old preview ports, or retired trial requirements.

Remaining identifiers are `src/api/prepare-paper03-dashboard.ts` in the [current prepare command](../CENTRAL_APPLICATION_RUNBOOK.md#prepare-and-launch), and the same script plus `tmp/arbix-paper-03-dashboard/` in the [Binance acceptance receipts](../TESTING_AND_ACCEPTANCE.md). Renaming those on-disk paths would require an implementation change.

## Exact original occurrence locations

### `AGENTS.md`

- **Migration or rollback** · 5 ×3, 19

### `README.md`

- **Current tool or command** · 47
- **Migration or rollback** · 67 ×3

### `docs/architecture.md`

- **Historical evidence** · 40, 42, 48 ×2, 69 ×12, 73 ×2, 75, 79, 81, 87 ×4, 163, 165, 167 ×2, 169 ×3, 171 ×6, 175 ×3, 177, 179 ×3, 185 ×4, 187 ×3, 189 ×7, 191, 203 ×2, 388, 396 ×2, 397, 398, 402, 406 ×2
- **Obsolete instruction** · 173, 394, 395 ×3, 399, 403

### `docs/CENTRAL_APPLICATION_RUNBOOK.md`

- **Current tool or command** · 22
- **Obsolete instruction** · 10 ×2, 13 ×2, 15 ×2

### `docs/CURRENT_HANDOFF.md`

- **Historical evidence** · 82 ×2, 92, 100 ×2, 101 ×3, 102 ×2, 103 ×2, 104 ×3, 105, 106, 107, 108, 109 ×3, 110 ×3, 111 ×6, 112 ×4, 114, 115, 116 ×2, 117 ×2, 118 ×2, 119 ×2, 123 ×2, 125 ×2, 128, 129, 131, 132, 133, 137, 140, 142, 151 ×3, 154, 156, 158 ×2
- **Obsolete instruction** · 113 ×3, 136 ×4

### `docs/DEVELOPMENT_LOG.md`

- **Historical evidence** · 3, 79, 81, 84 ×3, 85, 86 ×2, 88, 92, 93, 95, 97 ×2, 99, 101, 104 ×2, 105, 107, 110, 112, 115, 123, 125, 127 ×2, 128 ×2, 130, 134 ×3, 136, 138, 140 ×2, 142, 144, 146 ×2, 148, 150, 151, 153, 156 ×2, 158, 162 ×3, 167, 172, 173, 174, 179, 185, 190, 195, 201, 207, 213, 217, 219, 221, 223 ×2, 224 ×2, 226, 228 ×2, 229 ×2, 231, 234 ×3, 236, 239 ×3, 241, 244 ×3, 246, 248, 249 ×3, 251, 253, 254 ×3, 256, 258 ×3, 259 ×3, 263, 264 ×2, 269 ×2, 271, 274 ×3, 276, 278, 279 ×3, 281, 283, 284 ×3, 286, 288, 289 ×3, 291 ×2, 293, 294 ×6, 296, 298 ×2, 299 ×5, 301, 303, 304 ×5, 306, 309, 311, 313, 314 ×3, 316, 318, 319 ×3, 324 ×2, 334, 340 ×3, 344, 345 ×2, 351 ×2, 355 ×2, 356, 409, 421

### `docs/DEVELOPMENT_ROADMAP.md`

- **Historical evidence** · 33, 35 ×2, 52 ×2, 54 ×2, 58, 60 ×2, 64, 65 ×3, 74 ×2, 75 ×3, 76 ×8, 77 ×5, 78, 79, 80 ×4, 82, 84, 97 ×3, 103, 113

### `docs/FEATURE_REGISTRY.md`

- **Historical evidence** · 3 ×3, 26, 58, 65, 68 ×5, 69 ×5, 79 ×3, 80, 81 ×5, 98, 99, 106 ×4, 109 ×3, 111 ×5, 112 ×7, 118 ×8, 119 ×6, 125, 126

### `docs/LEGACY_ARBITRAGE_REFERENCE.md`

- **Historical evidence** · 1, 3 ×2, 14, 27, 28, 29, 63, 74, 76 ×2, 78, 145, 150 ×2, 156, 199, 205, 257 ×2, 260, 262, 267, 279, 281 ×2, 285, 292 ×2, 294, 296 ×5, 298 ×2, 300 ×3, 302 ×8, 306 ×2, 308 ×3, 326, 335, 336, 339, 340, 345, 358 ×2, 359, 363 ×2, 369, 401, 402, 421, 430, 432 ×2, 437 ×3, 438, 486, 493
- **Migration or rollback** · 304 ×4

### `docs/OPS_02_PUBLIC_SOAK.md`

- **Obsolete instruction** · 1, 3 ×2, 5 ×3, 7, 14, 19, 24, 33, 43 ×2, 48, 52, 54, 56, 66, 99, 103, 104, 105, 108, 111, 113, 115, 118 ×2, 134, 155 ×2

### `docs/PAPER_03_OPERATOR_RUN.md`

- **Obsolete instruction** · 1, 3 ×2, 5 ×3, 7 ×6, 11, 18, 24, 25, 28 ×2, 36 ×4, 38, 40, 44, 60, 63 ×4, 64, 65, 66, 67 ×2, 69, 70, 74 ×2, 83, 86, 88, 94, 104, 119 ×2, 122, 128 ×3

### `docs/PRODUCTION_RELEASE_RUNBOOK.md`

- **Current tool or command** · 11

### `docs/PROJECT_MASTER.md`

- **Migration or rollback** · 44 ×5

### `docs/RESEARCH_WORKSPACE.md`

- **Current tool or command** · 148

### `docs/REUSABLE_COMPONENTS.md`

- **Obsolete instruction** · 10 ×6

### `docs/SAFETY_INVARIANTS.md`

- **Historical evidence** · 19, 28 ×3, 39 ×3, 40, 41 ×2, 76 ×2, 80

### `docs/SPOT_FEE_CONFIGURATION.md`

- **Historical evidence** · 12 ×5, 14 ×3
- **Obsolete instruction** · 16 ×2, 18 ×5
- **Migration or rollback** · 5 ×2

### `docs/TESTING_AND_ACCEPTANCE.md`

- **Historical evidence** · 139, 153, 167, 227, 236 ×2, 250, 291 ×2, 299 ×2, 555 ×2, 579 ×2, 614 ×2, 616, 618, 630, 632, 634, 646, 679, 686 ×6, 708 ×2, 728, 735 ×2, 736 ×2, 738, 741, 745, 749, 753, 754 ×2, 757, 761 ×2, 768 ×2, 777, 780, 785 ×3, 787, 792 ×2, 797 ×5, 801, 827 ×7, 829, 831, 833, 841 ×5, 851 ×3, 853 ×5, 855, 863 ×3, 867, 869, 871 ×4, 883, 894 ×2, 898, 900, 902 ×2, 929, 931, 935, 947, 955, 957 ×3, 963, 968 ×2, 970, 979 ×2, 980 ×3, 983, 985 ×4, 987, 989, 991 ×5, 1012 ×3, 1018, 1034 ×3, 1035 ×4, 1038, 1042, 1056, 1058 ×2, 1060 ×2, 1066, 1072 ×2, 1086, 1090, 1092 ×4, 1097 ×2, 1108 ×2, 1118, 1126, 1134 ×2, 1150, 1164, 1179, 1187, 1188, 1190, 1198, 1204, 1217, 1219, 1225, 1226, 1227, 1232 ×2, 1234, 1236, 1240, 1245 ×2, 1247, 1249 ×2, 1253 ×3, 1254 ×3, 1255, 1256 ×3, 1257 ×2, 1258 ×3, 1261 ×2, 1263, 1269, 1270, 1271 ×2, 1272 ×3, 1278 ×2, 1281 ×2, 1283, 1285 ×2, 1289 ×3, 1290 ×3, 1291, 1292 ×2, 1293 ×3, 1297 ×2, 1299, 1305, 1310 ×4, 1312, 1314 ×2, 1318 ×4, 1319 ×4, 1320 ×2, 1321, 1322 ×2, 1323 ×2, 1329 ×2, 1331, 1333 ×7, 1339 ×2, 1340 ×4, 1341 ×4, 1344 ×2, 1352, 1356 ×3, 1362, 1366 ×3, 1371 ×3, 1373, 1375 ×2, 1379 ×4, 1380 ×2, 1381, 1382 ×2, 1388, 1389, 1393 ×2, 1395 ×2, 1397, 1399, 1403 ×6, 1404 ×3, 1405, 1406 ×2, 1412, 1413, 1415, 1417 ×2, 1419 ×3, 1421, 1427 ×3, 1441 ×3, 1443, 1445, 1456, 1457 ×2, 1460 ×2, 1462 ×2, 1464, 1468 ×2, 1469, 1470 ×3, 1476 ×7, 1477 ×2, 1480 ×3, 1485 ×4, 1487, 1493 ×2, 1495 ×3, 1496 ×2, 1499 ×7, 1501 ×9, 1503 ×5, 1505, 1515 ×2, 1517 ×9, 1519, 1521 ×7, 1523 ×6, 1529, 1532, 1538 ×7, 1544 ×4, 1546, 1548, 1552, 1558 ×2, 1560, 1562 ×4, 1564 ×5, 1574, 1579, 1580 ×3, 1583 ×2, 1585, 1587 ×3, 1597, 1598, 1603, 1604, 1607 ×2, 1609, 1611 ×4, 1621, 1626, 1627 ×3, 1630 ×2, 1632, 1644 ×2, 1651 ×2, 1672 ×2, 1696 ×2, 1710 ×3, 1734 ×2, 1736 ×2

### `docs/paper-execution-reliability.md`

- **Historical evidence** · 5

### `docs/safety-and-scope.md`

- **Obsolete instruction** · 5

### `docs/system-reliability-audit.md`

- **Historical evidence** · 24 ×2, 31, 34 ×2, 46, 51, 55
