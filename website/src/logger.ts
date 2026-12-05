import winston, { type Logger } from 'winston';

let _logger: Logger | undefined;

const getLogger = (): Logger => {
    if (_logger === undefined) {
        const logPath = import.meta.env.LOG_DIR;
        const serverLogFile = `${logPath}/website.log`;
        const transports: winston.transport[] = [];

        if (logPath !== undefined) {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- winston types its transports as interfaces with construct signatures
            transports.push(new winston.transports.File({ filename: serverLogFile }));
        }

        // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- winston types its transports as interfaces with construct signatures
        transports.push(new winston.transports.Console());
        _logger = winston.createLogger({
            level: import.meta.env.LOG_LEVEL ?? 'info',
            format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
            transports,
        });
    }
    return _logger;
};

export type InstanceLogger = ReturnType<typeof getInstanceLogger>;

export type LogFields = Record<string, unknown>;

export const getInstanceLogger = (instance: string) => {
    // Winston uses npm log levels by default. `fields` become top-level keys of the JSON log line.
    const log = (level: string, message: string, fields?: LogFields) =>
        getLogger().log(level, message, { ...fields, instance });
    return {
        error: (message: string, fields?: LogFields) => log('error', message, fields),
        warn: (message: string, fields?: LogFields) => log('warn', message, fields),
        info: (message: string, fields?: LogFields) => log('info', message, fields),
        http: (message: string, fields?: LogFields) => log('http', message, fields),
        verbose: (message: string, fields?: LogFields) => log('verbose', message, fields),
        debug: (message: string, fields?: LogFields) => log('debug', message, fields),
        silly: (message: string, fields?: LogFields) => log('silly', message, fields),
    };
};
