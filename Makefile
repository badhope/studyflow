.PHONY: up up-live up-all down ps logs surveyking-local

# 核心四件套：mysql + playedu + surveyking + kkfileview
up:
	cd deploy && docker compose --profile core up -d --build

# 核心 + 直播 + 网关（完整组合）
up-all:
	cd deploy && docker compose --profile core --profile live --profile gateway up -d --build

up-live:
	cd deploy && docker compose --profile core --profile live up -d

down:
	cd deploy && docker compose --profile core --profile live --profile gateway down

ps:
	cd deploy && docker compose --profile core --profile live --profile gateway ps

logs:
	cd deploy && docker compose --profile core --profile live --profile gateway logs -f --tail=100

# 本地无 Docker 时启动 SurveyKing（H2）
surveyking-local:
	bash scripts/run-surveyking-local.sh