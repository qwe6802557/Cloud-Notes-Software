const mongoose = require('mongoose');
const config = require('./index');

const RECONNECT_DELAY_MS = 5000;

const mongoOptions = {
    maxPoolSize: 10,
    connectTimeoutMS: 10000,
    retryWrites: true
};

let listenersBound = false;
let reconnectTimer = null;
let isShuttingDown = false;

const scheduleReconnect = () => {
    if (isShuttingDown || reconnectTimer || mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) {
        return;
    }
    reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        void connectDB();
    }, RECONNECT_DELAY_MS);
    if (typeof reconnectTimer.unref === 'function') {
        reconnectTimer.unref();
    }
};

// 全局仅绑定一次连接事件监听器，避免重连时重复叠加引发并发重连风暴
const bindConnectionListeners = () => {
    if (listenersBound) return;
    listenersBound = true;

    mongoose.connection.on('disconnected', () => {
        if (isShuttingDown) return;
        console.warn('MongoDB连接已断开，准备单次防抖重连...');
        scheduleReconnect();
    });

    mongoose.connection.on('error', err => {
        console.error(`MongoDB连接错误: ${err.message}`);
        scheduleReconnect();
    });
};

const connectDB = async () => {
    bindConnectionListeners();
    try {
        const conn = await mongoose.connect(config.mongoURI, mongoOptions);
        console.log(`MongoDB连接成功: 主机:${conn.connection.host} 端口:${conn.connection.port}`);
        return conn;
    } catch (error) {
        console.error(`MongoDB连接失败: ${error.message}`);
        if (config.environment === 'production' && !isShuttingDown) {
            console.log('5秒后尝试重新连接...');
            scheduleReconnect();
            return null;
        }
        process.exit(1);
    }
};

const closeDB = async () => {
    isShuttingDown = true;
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }
    if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close(false);
        console.log('MongoDB连接已关闭');
    }
};

module.exports = connectDB;
module.exports.closeDB = closeDB;
