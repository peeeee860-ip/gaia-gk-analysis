# 04 受入試験の対応表

IDは仕様書04の番号。旧テスト内の同名番号は過去の採番を含む。関連試験で確認した範囲を示す。

| ID | 観点 | 証拠と範囲 |
|---|---|---|
| T01 | 新規セッション・GK・MP4・非介入 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T02 | Cross/CK/FK/Throw-in | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T03 | P1 Y=13.84/54.16、X=52.5 | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T04 | P6前の落下・バウンド・転がり→選手接触 | 分岐・入力選択肢と仕様の照合。実試合映像による正誤判定は未実施 |
| T05 | バウンド→アウト、直接アウト | 分岐・入力選択肢と仕様の照合。実試合映像による正誤判定は未実施 |
| T06 | 中断・直接得点・静止 | 分岐・入力選択肢と仕様の照合。実試合映像による正誤判定は未実施 |
| T07 | 偶発的なかすり接触 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T08 | GK初回接触・試行あり | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T09 | GK初回接触・試行不明 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T10 | 非接触試行・キャッチ | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T11 | キャッチ確保 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T12 | パンチング／ディフレクション接触 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T13 | キャッチ接触・未確保 | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T14 | P1/P2の時刻、P4/P6共有 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T15 | 座標不明・時刻有効 | recording.test.js、final-spec.test.js の算出・欠損・境界試験。全座標の網羅検査は未実施 |
| T16 | 座標有効・時刻不明 | recording.test.js、final-spec.test.js の算出・欠損・境界試験。全座標の網羅検査は未実施 |
| T17 | Play時刻 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T18 | トラップ→即パス、シュート→セーブ/ブロック | 分岐・入力選択肢と仕様の照合。実試合映像による正誤判定は未実施 |
| T19 | 2独立プレー、3件目 | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T20 | 相手再開、味方再開、得点 | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T21 | Play 2が映像不足 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T22 | 2件配列だが未入力/不明スロット | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T23 | 部分記録で相手シュート/得点確認 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T24 | OG・得点側不明 | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T25 | 非介入と試行の混在 | final-spec.test.js / recording.test.js（単体・関連ケース） |
| T26 | 収集方針不明／介入のみ | 分岐・入力選択肢と仕様の照合。実試合映像による正誤判定は未実施 |
| T27 | 0m、0秒、負時間、N=0 | recording.test.js、final-spec.test.js の算出・欠損・境界試験。全座標の網羅検査は未実施 |
| T28 | 方向角・ゴール開口角 | recording.test.js、final-spec.test.js の算出・欠損・境界試験。全座標の網羅検査は未実施 |
| T29 | 30区画の内部・境界 | recording.test.js、final-spec.test.js の算出・欠損・境界試験。全座標の網羅検査は未実施 |
| T30 | P5が記録範囲外 | recording.test.js、final-spec.test.js の算出・欠損・境界試験。全座標の網羅検査は未実施 |
| T31 | 同一イベントの有効ペア | recording.test.js、final-spec.test.js の算出・欠損・境界試験。全座標の網羅検査は未実施 |
| T32 | フィルター・CSV・画面 | 共通集計と分析用JSONを確認。Analytics画面との比較は撤去により対象外 |
| T33 | 保存→復元→再編集→保存 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T34 | P4/P5座標のみ修正 | WebKitで8ケースを保存・復元。再編集はパンチのP5。関連単体試験も実施 |
| T35 | 上位回答を確保へ変更・Undo | 依存解除・削除復元の単体試験とMP4再リンク。Undo/Redoの実画面網羅は未実施 |
| T36 | IndexedDB保存失敗・連続保存 | final-storage.test.js の模擬トランザクション。実端末の容量超過は未実施 |
| T37 | 不正JSON・不正参照・重複ID | recording.test.js、final-spec.test.js、sessions.test.js。旧97件は未操作 |
| T38 | 追加統合・同一バックアップ再投入 | recording.test.js、final-spec.test.js、sessions.test.js。旧97件は未操作 |
| T39 | 旧バックアップ／旧IndexedDB | recording.test.js、final-spec.test.js、sessions.test.js。旧97件は未操作 |
| T40 | セッション情報編集・GK対応 | recording.test.js、final-spec.test.js、sessions.test.js。旧97件は未操作 |
| T41 | 既存の削除復元・Undo/Redo・映像再リンク | 依存解除・削除復元の単体試験とMP4再リンク。Undo/Redoの実画面網羅は未実施 |
| T42 | 分析用JSON/CSV | 分析JSONをWebKitで確認。CSVはNode試験、全組合せのファイル照合は未実施 |
| T43 | 新規・編集時の通常UI | WebKitで通常画面確認。全ショートカット網羅は未実施 |
| T44 | 配布ファイル・ブラウザ読込 | Pages配布リストのimport検査とローカル配布物のWebKit操作。公開未実施 |
