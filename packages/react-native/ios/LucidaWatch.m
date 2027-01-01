#import <React/RCTBridgeModule.h>
#import <TargetConditionals.h>

#if TARGET_OS_IOS
@interface RCT_EXTERN_MODULE (LucidaWatch, NSObject)
RCT_EXTERN_METHOD(nextWatchEvents : (RCTPromiseResolveBlock)resolve rejecter : (RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(ackWatchEvents : (NSArray *)events)
RCT_EXTERN_METHOD(pushWatchContext : (BOOL)analytics distinctId : (NSString *)distinctId)
@end
#endif
