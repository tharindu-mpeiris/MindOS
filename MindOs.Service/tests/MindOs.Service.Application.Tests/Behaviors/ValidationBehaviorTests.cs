using FluentValidation;
using MindOs.Service.Application.Abstractions.Messaging;
using MindOs.Service.Application.Behaviors;
using MindOs.Service.Domain.Common;

namespace MindOs.Service.Application.Tests.Behaviors;

/// <summary>
/// Covers the validation behaviour's short-circuit.
/// </summary>
/// <remarks>
/// The integration tests drive the pipeline, but only along paths where
/// validation passes — a handler is never reached when it does not, so the
/// interesting half is invisible there. These cover it directly: that a
/// failure stops the handler running, that it comes back as a
/// <see cref="Result"/> rather than an exception, and that it is built as the
/// right closed type.
/// </remarks>
public sealed class ValidationBehaviorTests
{
    private sealed record SampleCommand(string Name) : ICommand<string>;

    private sealed class SampleValidator : AbstractValidator<SampleCommand>
    {
        public SampleValidator() => RuleFor(command => command.Name).NotEmpty();
    }

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    [Fact]
    public async Task A_request_with_no_validator_reaches_the_handler()
    {
        var behavior = new ValidationBehavior<SampleCommand, Result<string>>([]);
        var reached = false;

        var result = await behavior.HandleAsync(
            new SampleCommand(""),
            () =>
            {
                reached = true;
                return Task.FromResult(Result.Success("handled"));
            },
            Ct);

        reached.ShouldBeTrue();
        result.IsSuccess.ShouldBeTrue();
    }

    [Fact]
    public async Task A_valid_request_reaches_the_handler()
    {
        var behavior = new ValidationBehavior<SampleCommand, Result<string>>([new SampleValidator()]);
        var reached = false;

        var result = await behavior.HandleAsync(
            new SampleCommand("ok"),
            () =>
            {
                reached = true;
                return Task.FromResult(Result.Success("handled"));
            },
            Ct);

        reached.ShouldBeTrue();
        result.Value.ShouldBe("handled");
    }

    [Fact]
    public async Task An_invalid_request_never_reaches_the_handler()
    {
        var behavior = new ValidationBehavior<SampleCommand, Result<string>>([new SampleValidator()]);
        var reached = false;

        var result = await behavior.HandleAsync(
            new SampleCommand(""),
            () =>
            {
                reached = true;
                return Task.FromResult(Result.Success("handled"));
            },
            Ct);

        // The point of the behaviour: a handler never sees input that failed
        // validation, so it does not have to re-check it.
        reached.ShouldBeFalse();

        // And it is a Result, not an exception — a malformed request is an
        // expected outcome of accepting input, not a fault.
        result.IsFailure.ShouldBeTrue();
        result.Error.Code.ShouldBe("request.invalid");
        result.Error.Type.ShouldBe(ErrorType.Validation);
    }

    [Fact]
    public async Task Every_validator_contributes_its_messages()
    {
        var behavior = new ValidationBehavior<SampleCommand, Result<string>>(
            [new SampleValidator(), new SecondValidator()]);

        var result = await behavior.HandleAsync(
            new SampleCommand(""),
            () => Task.FromResult(Result.Success("handled")),
            Ct);

        result.IsFailure.ShouldBeTrue();

        // Both validators ran; the caller is told everything that is wrong
        // rather than being made to fix one problem at a time.
        result.Error.Message.ShouldContain("must not be empty");
        result.Error.Message.ShouldContain("second rule");
    }

    private sealed class SecondValidator : AbstractValidator<SampleCommand>
    {
        public SecondValidator() =>
            RuleFor(command => command.Name).NotEmpty().WithMessage("second rule failed");
    }
}
