// Shared-library step: run the Playwright container for a suite, optionally sharded, then merge results.
def call(Map cfg = [:]) {
  def suite   = cfg.suite ?: 'regression'
  def browser = cfg.browser ?: 'chromium'
  def shards  = (cfg.shards ?: 1) as Integer
  def projects = [
    smoke:      '--project=api --grep @smoke',
    api:        '--project=invariants',                       // api+database+security+integration+clock+invariants chain
    security:   '--project=security',
    regression: '--project=invariants --grep @regression',
    ui:         browser == 'all' ? '--project=chromium --project=firefox --project=webkit' : "--project=${browser}",
    a11y:       '--project=accessibility',
    visual:     '--project=visual',
    full:       ''
  ]
  def args = projects[suite] ?: ''
  if (suite == 'ui' && shards > 1) {
    def branches = [:]
    for (int i = 1; i <= shards; i++) {
      def n = i
      branches["shard ${n}/${shards}"] = { sh "docker compose --profile qa run --rm automation npx playwright test ${args} --shard=${n}/${shards} --reporter=blob" }
    }
    parallel branches
    sh 'docker compose --profile qa run --rm automation npx playwright merge-reports --reporter=html,junit ./blob-report || true'
  } else {
    sh "docker compose --profile qa run --rm automation npx playwright test ${args}"
  }
}
