pipeline {
  agent any
  options { timestamps(); timeout(time: 60, unit: 'MINUTES'); disableConcurrentBuilds(); buildDiscarder(logRotator(numToKeepStr: '30')) }
  parameters {
    choice(name: 'SUITE', choices: ['regression', 'smoke', 'api', 'security', 'ui', 'a11y', 'visual', 'full'], description: 'What to run')
    choice(name: 'BROWSER', choices: ['chromium', 'firefox', 'webkit', 'all'], description: 'UI browser(s)')
    string(name: 'SHARDS', defaultValue: '2', description: 'UI shards')
    booleanParam(name: 'RUN_PERF_SMOKE', defaultValue: false, description: 'k6 smoke after functional tests')
  }
  environment {
    COMPOSE_PROJECT_NAME = "edb-${env.BUILD_NUMBER}"
    ADMIN_PASSWORD = credentials('edb-admin-password')
    RUN_ID = "b${env.BUILD_NUMBER}"
  }
  stages {
    stage('Static checks') {
      parallel {
        stage('Typecheck + lint + locator contract') {
          steps { dir('automation') { sh 'npm ci && npm run typecheck && npm run lint && npm run verify:locators' } }
        }
        stage('Backend unit tests') {
          steps { sh 'python3 -m venv .venv && . .venv/bin/activate && pip install -q -r apps/banking-backend/requirements.txt && (cd apps/banking-backend && python -m pytest -q)' }
        }
      }
    }
    stage('Bring up stack') {
      steps { sh 'docker compose up -d --build --wait' }
    }
    stage('Functional') {
      steps {
        script {
          def projects = [
            smoke: '--project=api --grep @smoke',
            api: '--project=invariants',
            security: '--project=security',
            regression: '--project=invariants --grep @regression',
            ui: params.BROWSER == 'all' ? '--project=chromium --project=firefox --project=webkit' : "--project=${params.BROWSER}",
            a11y: '--project=accessibility',
            visual: '--project=visual',
            full: ''
          ]
          def args = projects[params.SUITE] ?: ''
          def shardCount = params.SHARDS as Integer
          if (params.SUITE == 'ui' && shardCount > 1) {
            def branches = [:]
            for (int i = 1; i <= shardCount; i++) {
              def n = i
              branches["shard ${n}/${params.SHARDS}"] = {
                sh "docker compose --profile qa run --rm automation npx playwright test ${args} --shard=${n}/${params.SHARDS} --reporter=blob"
              }
            }
            parallel branches
            sh 'docker compose --profile qa run --rm automation npx playwright merge-reports --reporter=html,junit ./blob-report || true'
          } else {
            sh "docker compose --profile qa run --rm automation npx playwright test ${args}"
          }
        }
      }
    }
    stage('Performance smoke') {
      when { expression { params.RUN_PERF_SMOKE } }
      steps { sh 'docker compose --profile perf run --rm k6 run --summary-export=/reports/smoke.json /scripts/smoke.js' }
    }
  }
  post {
    always {
      junit allowEmptyResults: true, testResults: 'automation/reports/junit/*.xml'
      publishHTML(target: [reportDir: 'automation/reports/html', reportFiles: 'index.html', reportName: 'Playwright Report', keepAll: true, allowMissing: true, alwaysLinkToLastBuild: true])
      archiveArtifacts artifacts: 'automation/reports/**, automation/artifacts/**, performance/reports/**', allowEmptyArchive: true
      sh 'docker compose --profile qa --profile perf logs --no-color > compose-logs.txt || true'
      archiveArtifacts artifacts: 'compose-logs.txt', allowEmptyArchive: true
      sh 'docker compose --profile qa --profile perf down -v --remove-orphans || true'
    }
    failure { echo 'Build failed: see Playwright report, traces under artifacts/, and compose-logs.txt' }
  }
}
