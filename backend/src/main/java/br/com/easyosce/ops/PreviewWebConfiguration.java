package br.com.easyosce.ops;

import java.nio.file.Path;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.http.CacheControl;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
@Profile("preview")
@ConditionalOnWebApplication
class PreviewWebConfiguration implements WebMvcConfigurer {
    private final String staticDir;

    PreviewWebConfiguration(@Value("${osce.preview.static-dir:/app/static}") String staticDir) {
        this.staticDir = staticDir;
    }

    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        String root = Path.of(staticDir).toAbsolutePath().normalize().toUri().toString();
        if (!root.endsWith("/")) {
            root = root + "/";
        }
        registry.addResourceHandler("/assets/**")
            .addResourceLocations(root + "assets/")
            .setCacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable());
        registry.addResourceHandler("/index.html", "/service-worker.js", "/favicon.ico", "/favicon.svg")
            .addResourceLocations(root)
            .setCacheControl(CacheControl.noCache());
    }

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/").setViewName("forward:/index.html");
    }
}
