# 1. Build Stage
FROM eclipse-temurin:21-jdk-alpine AS builder
WORKDIR /app

# Gradle 래퍼 및 설정 파일 복사
COPY gradlew settings.gradle.kts build.gradle.kts ./
COPY gradle ./gradle

# 종속성 사전 다운로드 (빌드 캐싱 최적화 & Windows CRLF 방지)
RUN sed -i 's/\r$//' gradlew && chmod +x gradlew && ./gradlew dependencies --no-daemon || true

# 소스 코드 복사 및 애플리케이션 빌드
COPY src ./src
RUN ./gradlew bootJar --no-daemon -x test

# 2. Runtime Stage
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app

# Install ffmpeg (and ffprobe) for audio editing and waveform analysis
RUN apk add --no-cache ffmpeg ca-certificates

# 빌드 결과물 복사
COPY --from=builder /app/build/libs/musichub-backend-0.0.1-SNAPSHOT.jar app.jar

ENV TZ=Asia/Seoul
EXPOSE 8080

ENTRYPOINT ["java", "-Djava.net.preferIPv4Stack=true", "-jar", "app.jar"]
