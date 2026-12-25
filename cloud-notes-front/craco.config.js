const fs = require('fs');
const path = require('path');
const { BundleAnalyzerPlugin } = require('webpack-bundle-analyzer');
const CompressionPlugin = require('compression-webpack-plugin');
const CracoLessPlugin = require('craco-less');
const evalSourceMapMiddleware = require('react-dev-utils/evalSourceMapMiddleware');
const noopServiceWorkerMiddleware = require('react-dev-utils/noopServiceWorkerMiddleware');
const redirectServedPathMiddleware = require('react-dev-utils/redirectServedPathMiddleware');
const paths = require('react-scripts/config/paths');
const pkg = require('./package.json');

module.exports = {
  webpack: {
    alias: {
      '@': path.resolve(__dirname, 'src')
    },
    plugins: [
      process.env.ANALYZE && new BundleAnalyzerPlugin(),
      new CompressionPlugin({
        test: /\.(js|css|html|svg)$/,
        algorithm: 'gzip',
        threshold: 10240,
        minRatio: 0.8
      })
    ].filter(Boolean),
    configure: webpackConfig => {
      const definePlugin = (webpackConfig.plugins || []).find(
        plugin => plugin?.constructor?.name === 'DefinePlugin' && plugin.definitions?.['process.env']
      );
      if (definePlugin) {
        definePlugin.definitions['process.env'].REACT_APP_VERSION = JSON.stringify(pkg.version || '');
        definePlugin.definitions['process.env'].REACT_APP_BUILD_NUMBER = JSON.stringify(String(pkg.buildNumber || 1));
      }

      if (webpackConfig.mode === 'production') {
        webpackConfig.cache = {
          type: 'filesystem',
          buildDependencies: {
            config: [__filename]
          }
        };
        webpackConfig.target = ['web', 'es2015'];
        webpackConfig.optimization = {
          ...webpackConfig.optimization,
          usedExports: true,
          moduleIds: 'deterministic',
          runtimeChunk: 'single',
          splitChunks: {
            chunks: 'all',
            maxInitialRequests: 30,
            maxAsyncRequests: 30,
            minSize: 20000,
            cacheGroups: {
              antd: {
                name: 'chunk-antd',
                chunks: 'initial',
                test: /[\\/]node_modules[\\/]antd[\\/]/,
                priority: 10
              },
              reactPackage: {
                name: 'chunk-react',
                chunks: 'initial',
                test: /[\\/]node_modules[\\/](react|react-dom|react-router-dom)[\\/]/,
                priority: 12
              },
              mermaidGraph: {
                chunks: 'async',
                test: /[\\/]node_modules[\\/](mermaid|cytoscape|elkjs|dagre|khroma|d3-.*)[\\/]/,
                priority: 15,
                reuseExistingChunk: true
              },
              bytemdEditor: {
                chunks: 'async',
                test: /[\\/]node_modules[\\/](bytemd|@bytemd|codemirror|unified|remark|rehype|micromark|mdast|hast)[\\/]/,
                priority: 14,
                reuseExistingChunk: true
              },
              mathHighlight: {
                chunks: 'async',
                test: /[\\/]node_modules[\\/](katex|highlight\.js)[\\/]/,
                priority: 13,
                reuseExistingChunk: true
              },
              vendors: {
                name: 'chunk-vendors',
                chunks: 'initial',
                test: /[\\/]node_modules[\\/]/,
                priority: -10
              }
            }
          }
        };
        webpackConfig.resolve = {
          ...webpackConfig.resolve,
          fallback: {
            fs: false,
            path: false
          }
        };
      }

      return webpackConfig;
    }
  },
  devServer: devServerConfig => {
    devServerConfig.port = 3000;
    devServerConfig.proxy = {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        pathRewrite: { '^/api': '' }
      }
    };

    devServerConfig.setupMiddlewares = (middlewares, devServer) => {
      if (!devServer) {
        return middlewares;
      }

      middlewares.unshift(evalSourceMapMiddleware(devServer));

      if (fs.existsSync(paths.proxySetup)) {
        require(paths.proxySetup)(devServer.app);
      }

      middlewares.push(redirectServedPathMiddleware(paths.publicUrlOrPath));
      middlewares.push(noopServiceWorkerMiddleware(paths.publicUrlOrPath));

      return middlewares;
    };

    delete devServerConfig.onBeforeSetupMiddleware;
    delete devServerConfig.onAfterSetupMiddleware;

    return devServerConfig;
  },
  jest: {
    configure: jestConfig => {
      jestConfig.moduleNameMapper = {
        ...jestConfig.moduleNameMapper,
        '^@/(.*)$': '<rootDir>/src/$1'
      };
      try {
        require.resolve('@testing-library/jest-dom');
      } catch {
        jestConfig.setupFilesAfterEnv = (jestConfig.setupFilesAfterEnv || []).filter(
          file => !String(file).includes('setupTests')
        );
      }
      return jestConfig;
    }
  },
  plugins: [
    {
      plugin: CracoLessPlugin,
      options: {
        lessLoaderOptions: {
          lessOptions: {
            javascriptEnabled: true
          }
        }
      }
    }
  ]
};
